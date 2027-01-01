import {
  createDefaultIcon,
  createMapCameraPosition,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  OpenLayersDesign,
  OpenLayersMapViewState,
  OpenLayersProvider,
  type OpenLayersConfig,
  type OpenLayersMapDesignType,
  type OpenLayersMapViewController,
  type OpenLayersMapViewStateInterface,
} from '@mapconductor/js-for-openlayers';
import { registerCodec } from '@mapconductor/js-elements/codec';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import { OPENLAYERS_DESIGN_CODEC, type EncodedOpenLayersDesign } from './design';

// The browser half of design.ts's codec: the id of a constant gives
// js-for-openlayers' object (identity matters to `===` checks in apps).
const builtInDesigns = new Map<string, OpenLayersDesign>(
  [OpenLayersDesign.OpenStreetMap, OpenLayersDesign.None].map((d) => [d.id, d]),
);
registerCodec<OpenLayersDesign>({
  name: OPENLAYERS_DESIGN_CODEC,
  test: (v): v is OpenLayersDesign => v instanceof OpenLayersDesign,
  encode: (d): EncodedOpenLayersDesign => ({ id: d.id }),
  decode: (v) => {
    const { id } = v as EncodedOpenLayersDesign;
    const known = builtInDesigns.get(id);
    if (!known) throw new Error(`MapConductor: unknown OpenLayersDesign "${id}"`);
    return known;
  },
});

/** What `<OpenLayersMapView>` sends: react-for-openlayers's props, minus callbacks and state. */
export interface OpenLayersMapViewParams extends MapViewParams {
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: OpenLayersMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  options?: OpenLayersConfig['options'];
}

type Controller = OpenLayersMapViewController & MapViewHostController;

/** Raised in place of the error of an initialize() whose map was destroyed meanwhile. */
const DESTROYED_BEFORE_LOAD = new Error('OpenLayersMapView destroyed before load');

/** Steepest tilt the CSS plane shows (the views' `experimentalTilt`). */
const MAX_PLANE_TILT = 60;

/**
 * `<mc-openlayers-map-view>`: react-for-openlayers's / vue-for-openlayers's
 * `OpenLayersMapView`. The provider-independent steps are in MapViewElement.
 *
 * The 2D view fakes tilt and drives rotation as in React / Vue: the map is
 * drawn on a larger "plane" inside the canvas container, turned / tilted with
 * a CSS transform. js-for-openlayers' holder maps through it (its
 * toScreenOffset is in the container's pixels, where the bubbles and
 * animations are) and relies on this layout: the plane is the map's target
 * and its parent is the untransformed viewport. While the plane is
 * transformed the flattened canvas markers are hidden and drawn upright on a
 * canvas of their own instead (`OpenLayersTiltMarkerCanvas`).
 */
export class OpenLayersMapViewElement extends MapViewElement<OpenLayersMapViewStateInterface, Controller, OpenLayersMapViewParams> {
  private disposeProvider: (() => void) | null = null;
  private viewport: HTMLElement | null = null;
  private plane: HTMLElement | null = null;
  private billboards: TiltMarkerCanvas | null = null;
  private viewportObserver: ResizeObserver | null = null;
  /** The plane as last applied: `tilt,bearing,side`. */
  private planeKey = '';
  private planeFrame = 0;
  private nativeMarkersVisible: boolean | null = null;

  protected override createState(params: OpenLayersMapViewParams): OpenLayersMapViewStateInterface {
    return new OpenLayersMapViewState({
      id: params.stateId,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override initializeMap(container: HTMLElement, state: OpenLayersMapViewStateInterface, params: OpenLayersMapViewParams): Promise<Controller> {
    // The container is the views' outer element: it clips the plane, and is
    // isolated so the billboards and moved controls stay under the element's
    // own layers (animations, bubbles, attribution).
    container.style.position = 'relative';
    container.style.overflow = 'hidden';
    container.style.isolation = 'isolate';
    this.viewport = container;
    const plane = document.createElement('div');
    container.append(plane);
    this.plane = plane;
    this.planeKey = '';
    this.nativeMarkersVisible = null;
    // Sized before OpenLayers reads it, so the first frame is already the right plane.
    this.layoutPlane(false);
    this.viewportObserver = new ResizeObserver(() => this.layoutPlane(true));
    this.viewportObserver.observe(container);

    const provider = new OpenLayersProvider();
    let alive = true;
    this.disposeProvider = () => { alive = false; provider.destroy(); };
    const config: OpenLayersConfig = {
      container: plane,
      initCameraPosition: state.cameraPosition,
      mapDesignType: state.mapDesignType,
      maxZoom: params.maxZoom,
      minZoom: params.minZoom,
      restrictBounds: params.restrictBounds ?? undefined,
      markerTilingOptions: params.markerTilingOptions,
      polylineTilingOptions: params.polylineTilingOptions,
      circleTilingOptions: params.circleTilingOptions,
      options: params.options,
    };
    return provider.initialize(config).then(
      (ctrl) => {
        // Keep the controls (zoom, rotate, attribution) outside the transformed
        // plane. Moving the DOM nodes does not remove their handlers.
        if (alive) plane.querySelectorAll<HTMLElement>('.ol-control').forEach((control) => container.append(control));
        return ctrl as Controller;
      },
      (error: unknown) => { throw alive ? error : DESTROYED_BEFORE_LOAD; },
    );
  }

  protected override destroyMap(): void {
    cancelAnimationFrame(this.planeFrame);
    this.viewportObserver?.disconnect();
    this.viewportObserver = null;
    this.billboards?.stop();
    this.billboards = null;
    this.disposeProvider?.();
    this.disposeProvider = null;
    // The canvas container outlives the map (it is the server's): take out what was put in it.
    this.viewport?.querySelectorAll(':scope > .ol-control').forEach((control) => control.remove());
    this.plane?.remove();
    this.plane = this.viewport = null;
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return error === DESTROYED_BEFORE_LOAD;
  }

  protected override onControllerReady(controller: Controller): () => void {
    if (this.viewport) this.billboards = new TiltMarkerCanvas(controller, this.viewport);
    this.layoutPlane(true);
    // The holder has no screen position before OpenLayers' first frame
    // (toScreenOffset returns null): bubbles skip that frame and are placed once it lands.
    const map = controller.holder.map;
    const onFirstFrame = () => this.queueLayout();
    map.once('rendercomplete', onFirstFrame);
    return () => {
      map.un('rendercomplete', onFirstFrame);
      this.billboards?.stop();
      this.billboards = null;
    };
  }

  /** Every camera change comes through here (the views' visualTilt / visualBearing). */
  protected override queueLayout(): void {
    super.queueLayout();
    this.layoutPlane(true);
  }

  /** The views' `mapPlaneStyle` and the watchers on it. */
  private layoutPlane(resizeMap: boolean): void {
    const viewport = this.viewport;
    const plane = this.plane;
    if (!viewport || !plane) return;
    const camera = this.state.cameraPosition;
    // Negative tilt is a forward target shift in the controller; the plane
    // always uses the corresponding positive angle.
    const tilt = Math.min(MAX_PLANE_TILT, Math.abs(camera.tilt));
    const bearing = camera.bearing;
    // The plane has to cover the viewport whatever the angle. Undoing the tilt
    // stretches the viewport to H / cos(tilt) along the screen's vertical, and
    // undoing the rotation turns that rectangle by the bearing; a square as
    // wide as its diagonal covers it at every bearing.
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    const side = width > 0 && height > 0 ? Math.ceil(Math.hypot(width, height / Math.cos((tilt * Math.PI) / 180))) : null;
    const key = `${tilt},${bearing},${side}`;
    if (key !== this.planeKey) {
      this.planeKey = key;
      const size = side != null ? `${side}px` : '200%';
      // Transforms apply right to left: turn the map first, then tilt it about
      // the *screen* x axis. js-for-openlayers' holder applies the same angles
      // (the controller's visual tilt / bearing) about the viewport's centre.
      plane.style.cssText =
        `position:absolute;left:50%;top:50%;width:${size};height:${size};` +
        `transform:translate(-50%, -50%) rotateX(${tilt}deg) rotateZ(${bearing}deg);` +
        'transform-origin:50% 50%;transform-style:flat;will-change:transform;backface-visibility:hidden';
      if (resizeMap) {
        cancelAnimationFrame(this.planeFrame);
        // The plane's size follows the tilt and the viewport: OpenLayers reads it again.
        this.planeFrame = requestAnimationFrame(() => this.controller?.getMap().updateSize());
      }
    }
    // The native marker layer (flat, north-up) or upright billboards (tilted or rotated).
    const ctrl = this.controller;
    if (!ctrl) return;
    const useBillboards = tilt > 0.5 || Math.abs(bearing) > 0.01;
    if (this.nativeMarkersVisible !== !useBillboards) {
      this.nativeMarkersVisible = !useBillboards;
      ctrl.setNativeMarkersVisible(!useBillboards);
    }
    this.billboards?.setActive(useBillboards);
  }
}

/**
 * react-for-openlayers's / vue-for-openlayers's `OpenLayersTiltMarkerCanvas`: the
 * non-tiled markers as upright billboards while the plane is transformed.
 * One `<canvas>` in the untransformed viewport, redrawn on a rAF so markers
 * stay glued to the map during pans / zooms / tilts. Draw-only: clicks go
 * through the map's tap handler. Tiled markers are in the raster tile layer,
 * part of the plane.
 */
class TiltMarkerCanvas {
  private canvas: HTMLCanvasElement | null = null;
  private raf = 0;
  private readonly images = new Map<string, HTMLImageElement>();

  constructor(private readonly controller: OpenLayersMapViewController, private readonly parent: HTMLElement) {}

  setActive(active: boolean): void {
    if (active === (this.canvas !== null)) return;
    if (!active) { this.stop(); return; }
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;z-index:600;pointer-events:none';
    this.parent.append(canvas);
    this.canvas = canvas;
    this.raf = requestAnimationFrame(() => this.draw());
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.canvas?.remove();
    this.canvas = null;
  }

  private imageFor(url: string): HTMLImageElement | null {
    let img = this.images.get(url);
    if (!img) {
      img = new Image();
      img.src = url;
      this.images.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  private draw(): void {
    const canvas = this.canvas;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const width = this.parent.clientWidth;
    const height = this.parent.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const holder = this.controller.holder;
    const items = this.controller
      .getNonTiledMarkerStates()
      // Animating markers (Drop / Bounce) are drawn by the animation layer.
      .filter((marker) => marker.getAnimation() == null)
      .flatMap((marker) => {
        const bitmapIcon = (marker.icon ?? createDefaultIcon()).toBitmapIcon();
        // Null before OpenLayers' first frame.
        const screen = holder.toScreenOffset(marker.position);
        return screen ? [{ bitmapIcon, x: screen.x, y: screen.y, zIndex: marker.zIndex ?? 0 }] : [];
      })
      // A larger zIndex paints last (in front); on a tie, nearer markers (lower
      // on screen) paint last, and on the same row the left one does: the
      // markerDrawOrder rule with the bearing applied, read off the screen.
      .sort((a, b) => (a.zIndex - b.zIndex) || (a.y - b.y) || (b.x - a.x));

    for (const { bitmapIcon, x, y } of items) {
      const img = this.imageFor(bitmapIcon.url);
      if (!img) continue;
      const { width: w, height: h } = bitmapIcon.size;
      ctx.drawImage(img, x - bitmapIcon.anchor.x * w, y - bitmapIcon.anchor.y * h, w, h);
    }
    this.raf = requestAnimationFrame(() => this.draw());
  }
}
