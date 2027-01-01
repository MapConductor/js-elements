import {
  RasterTilePreferenceKey,
  createDefaultIcon,
  createMapCameraPosition,
  type CircleTilingOptions,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
  type PolylineTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  HereProvider,
  HereViewState,
  type HereConfig,
  type HereMapDesignType,
  type HereMapViewController,
  type HereViewStateInterface,
} from '@mapconductor/js-for-here';
import { MapViewElement, scopeFor, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import './design';

/** What `<HereMapView>` sends: react-for-here's HereMapView2D props, minus callbacks, state and `platform`. */
export interface HereMapViewParams extends MapViewParams {
  /** Builds the page's `H.service.Platform` (react-for-here takes the platform itself). */
  apiKey?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: HereMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  /** Optional pixel ratio override (default: devicePixelRatio). */
  pixelRatio?: number;
  markerTilingOptions?: MarkerTilingOptions;
  polylineTilingOptions?: PolylineTilingOptions;
  circleTilingOptions?: CircleTilingOptions;
}

type Controller = HereMapViewController & MapViewHostController;

const MISSING_API_KEY_MESSAGE =
  'HERE API key is required. Pass apiKey to <HereMapView>, or set PUBLIC_HERE_API_KEY in the site\'s environment.';

// ---- the HERE Maps API for JavaScript (a global `H` from HERE's CDN) ----

const HERE_BASE_URL = 'https://js.api.here.com/v3/3.2.13.0/';
/** In this order: every module extends `H` from core (react-sdk examples/basic/index.html). */
const HERE_SCRIPTS = ['mapsjs-core.js', 'mapsjs-service.js', 'mapsjs-ui.js', 'mapsjs-mapevents.js'];
const HERE_UI_CSS = 'mapsjs-ui.css';
const HERE_MARKER_ATTR = 'data-mc-here-api';

let hereLoad: Promise<void> | null = null;

function hereReady(): boolean {
  const h = (globalThis as { H?: { Map?: unknown; service?: { Platform?: unknown }; mapevents?: unknown; ui?: unknown } }).H;
  return Boolean(h?.Map && h.service?.Platform && h.mapevents && h.ui);
}

/**
 * React / Vue leave the `<script>` tags to the page; a ```mapconductor block
 * cannot add them, so the element loads them, once per page. A page that has
 * its own tags (already run) is used as it is.
 */
function loadHereApi(): Promise<void> {
  if (hereReady()) return Promise.resolve();
  hereLoad ??= new Promise<void>((resolve, reject) => {
    if (!document.querySelector(`link[${HERE_MARKER_ATTR}]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = HERE_BASE_URL + HERE_UI_CSS;
      link.setAttribute(HERE_MARKER_ATTR, '');
      document.head.append(link);
    }
    const scripts: HTMLScriptElement[] = [];
    let pending = HERE_SCRIPTS.length;
    for (const file of HERE_SCRIPTS) {
      const script = document.createElement('script');
      script.src = HERE_BASE_URL + file;
      // An inserted script with async off runs in insertion order: core before the rest,
      // while all four download at once.
      script.async = false;
      script.setAttribute(HERE_MARKER_ATTR, '');
      script.addEventListener('load', () => {
        if (--pending === 0) resolve();
      }, { once: true });
      script.addEventListener('error', () => {
        // The next map tries again from scratch.
        for (const s of scripts) s.remove();
        hereLoad = null;
        reject(new Error(`Failed to load the HERE Maps API for JavaScript (${script.src})`));
      }, { once: true });
      scripts.push(script);
      document.head.append(script);
    }
  });
  return hereLoad;
}

/** One platform per key and page, as an app makes once (`new H.service.Platform({ apikey })`). */
const platforms = new Map<string, H.service.Platform>();
function platformFor(apiKey: string): H.service.Platform {
  let platform = platforms.get(apiKey);
  if (!platform) {
    platform = new H.service.Platform({ apikey: apiKey });
    platforms.set(apiKey, platform);
  }
  return platform;
}

/** The element went away while the HERE scripts were loading. */
class DestroyedBeforeLoadError extends Error {}

/**
 * `<mc-here-map-view>`: react-for-here's `HereMapView2D` / vue-for-here's view.
 * The provider-independent steps are in MapViewElement; this adds what the HERE
 * view adds: the scripts and platform, the CSS tilt plane, the upright marker
 * billboards drawn while it is tilted, the HERE imprint kept out of the plane,
 * and the device-pixel raster tile preference.
 *
 * Not ported: React / Vue recreate the map when minZoom / maxZoom /
 * restrictBounds change; here a change goes through setCameraRestriction
 * (MapViewElement.applyParams), as for the other providers.
 */
export class HereMapViewElement extends MapViewElement<HereViewStateInterface, Controller, HereMapViewParams> {
  private provider: HereProvider | null = null;
  /** The untransformed frame (the server's canvas div) and the map plane inside it. */
  private frame: HTMLElement | null = null;
  private plane: HTMLElement | null = null;
  private frameObserver: ResizeObserver | null = null;
  private frameSize: { width: number; height: number } | null = null;
  /** What the plane was last laid out for, so a camera tick that changes nothing costs nothing. */
  private planeKey = '';
  private planeTransformed = false;
  private resizeFrame = 0;
  private billboards: TiltMarkerCanvas | null = null;
  private nodes: HTMLElement[] = [];

  protected override createState(params: HereMapViewParams): HereViewStateInterface {
    return new HereViewState({
      id: params.stateId,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override registerEarlyServices(state: HereViewStateInterface): () => void {
    // HERE lays a raster tile out in **device** pixels. On a 2x screen a tile
    // declared as 512 covers 256 CSS px, so the map asks for a zoom one level
    // deeper: half-size labels, twice the roads (vue-for-here). Google Maps and
    // Leaflet lay theirs out in CSS px, which is why the provider says it.
    state.serviceRegistry.put(RasterTilePreferenceKey, { preferredTileSize: 512, layoutInDevicePixels: true });
    return () => state.serviceRegistry.remove(RasterTilePreferenceKey);
  }

  protected override initializeMap(container: HTMLElement, state: HereViewStateInterface, params: HereMapViewParams): Promise<Controller> {
    const apiKey = params.apiKey?.trim();
    if (!apiKey) {
      this.showError(container, MISSING_API_KEY_MESSAGE);
      return Promise.reject(new Error(MISSING_API_KEY_MESSAGE));
    }
    // The map goes on a plane of its own, clipped by the frame: tilt and bearing turn
    // the plane. z-index makes the frame a stacking context, so HERE's own z-indices
    // stay under the element's animation and bubble layers.
    container.style.position = 'relative';
    container.style.overflow = 'hidden';
    container.style.zIndex = '0';
    const plane = document.createElement('div');
    container.append(plane);
    this.frame = container;
    this.plane = plane;
    this.nodes.push(plane);
    this.frameObserver = new ResizeObserver(() => {
      this.frameSize = { width: container.clientWidth, height: container.clientHeight };
      this.layoutPlane();
    });
    this.frameObserver.observe(container);
    this.frameSize = { width: container.clientWidth, height: container.clientHeight };
    this.layoutPlane();

    const provider = new HereProvider();
    this.provider = provider;
    return loadHereApi()
      .then(() => {
        if (this.provider !== provider) throw new DestroyedBeforeLoadError('destroyed before the HERE API loaded');
        const config: HereConfig = {
          container: plane,
          initCameraPosition: state.cameraPosition,
          mapDesignType: state.mapDesignType,
          minZoom: params.minZoom,
          maxZoom: params.maxZoom,
          restrictBounds: params.restrictBounds ?? undefined,
          pixelRatio: params.pixelRatio,
          platform: platformFor(apiKey),
          markerTilingOptions: params.markerTilingOptions,
          polylineTilingOptions: params.polylineTilingOptions,
          circleTilingOptions: params.circleTilingOptions,
        };
        return provider.initialize(config);
      })
      .then((raw) => {
        const ctrl = raw as Controller;
        // Hidden up front when starting tilted, so the markers the overlays add next are
        // created hidden (no flattened-icon flash before the billboards take over).
        ctrl.setNativeMarkersVisible(!this.planeTransformed);
        this.moveImprint();
        requestAnimationFrame(() => this.moveImprint());
        return ctrl;
      })
      .catch((error: unknown) => {
        if (!(error instanceof DestroyedBeforeLoadError)) {
          this.showError(container, error instanceof Error ? error.message : String(error));
        }
        throw error;
      });
  }

  protected override destroyMap(): void {
    this.provider?.destroy();
    this.provider = null;
    this.billboards?.stop();
    this.billboards = null;
    this.frameObserver?.disconnect();
    this.frameObserver = null;
    cancelAnimationFrame(this.resizeFrame);
    this.frame?.querySelectorAll(':scope > .H_imprint').forEach((el) => el.remove());
    for (const node of this.nodes.splice(0)) node.remove();
    this.frame = this.plane = null;
    this.planeKey = '';
    this.planeTransformed = false;
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return error instanceof DestroyedBeforeLoadError;
  }

  protected override onControllerReady(controller: Controller): () => void {
    const frame = this.frame;
    if (frame) this.billboards = new TiltMarkerCanvas(frame, controller);
    // Laid out again from the controller's visual camera; a map that starts tilted
    // shows its billboards from the start.
    this.planeKey = '';
    this.layoutPlane();
    if (this.planeTransformed) this.billboards?.start();
    // vue-for-here's watch on markerStates: markers added while tilted are hidden too.
    const unsubscribe = scopeFor(this).markerCollector.subscribe(() => {
      controller.setNativeMarkersVisible(!this.planeTransformed);
    });
    return () => {
      unsubscribe();
      this.billboards?.stop();
      this.billboards = null;
    };
  }

  /** Every camera tick comes through here (camera listeners, state changes): the plane follows. */
  protected override queueLayout(): void {
    super.queueLayout();
    this.layoutPlane();
  }

  /**
   * vue-for-here's mapPlaneStyle. HERE v3 has no tilt or rotation: both are a CSS
   * transform of an oversized plane. Flat and north-up the plane fills the frame
   * 1:1 (an oversized plane would clip HERE's imprint and enlarge the map's pixel
   * space). Otherwise it is a square as wide as the diagonal of the viewport
   * stretched by 1 / cos(tilt), so it covers the frame at every bearing.
   */
  private layoutPlane(): void {
    const plane = this.plane;
    if (!plane) return;
    const ctrl = this.controller;
    const camera = this.state.cameraPosition;
    const tilt = ctrl ? ctrl.getVisualTilt() : Math.min(60, Math.abs(camera.tilt));
    const bearing = ctrl ? ctrl.getVisualBearing() : camera.bearing;
    const transformed = tilt > 0.5 || Math.abs(bearing) > 0.01;
    const size = this.frameSize;
    const side = transformed && size
      ? Math.ceil(Math.hypot(size.width, size.height / Math.cos((tilt * Math.PI) / 180)))
      : null;
    const key = transformed ? `${tilt}|${bearing}|${side}` : 'flat';
    if (key === this.planeKey) return;
    this.planeKey = key;
    plane.style.cssText = transformed
      ? 'position:absolute;left:50%;top:50%;' +
        `width:${side != null ? `${side}px` : '200%'};height:${side != null ? `${side}px` : '200%'};` +
        // Right to left: turn the map first, then tilt it about the *screen* x axis.
        `transform:translate(-50%, -50%) rotateX(${tilt}deg) rotateZ(${bearing}deg);` +
        'transform-origin:50% 50%;transform-style:flat;will-change:transform;backface-visibility:hidden'
      : 'position:absolute;inset:0;width:100%;height:100%';
    if (transformed !== this.planeTransformed) {
      this.planeTransformed = transformed;
      // Native markers live on the plane, so its transform flattens them: hide them
      // and draw upright billboards instead while it applies.
      ctrl?.setNativeMarkersVisible(!transformed);
      if (transformed) this.billboards?.start();
      else this.billboards?.stop();
    }
    if (ctrl) {
      cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = requestAnimationFrame(() => ctrl.holder.map.getViewPort().resize());
    }
  }

  /**
   * HERE draws its logo and copyright (`.H_imprint`) inside the map element, which
   * is the transformed plane: tilted, they are clipped and skewed. Moved into the
   * frame they stay upright and visible (vue-for-here's moveImprint).
   */
  private moveImprint(): void {
    const frame = this.frame;
    const imprint = this.plane?.querySelector<HTMLElement>('.H_imprint');
    if (!frame || !imprint) return;
    frame.querySelectorAll(':scope > .H_imprint').forEach((el) => {
      if (el !== imprint) el.remove();
    });
    if (imprint.parentElement !== frame) frame.append(imprint);
  }

  /** As ArcGIS's: the reason the map is not there, in its place. */
  private showError(container: HTMLElement, message: string): void {
    const node = document.createElement('div');
    node.setAttribute('role', 'alert');
    node.style.cssText =
      'position:absolute;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;' +
      'padding:24px;box-sizing:border-box;background:#fff;color:#b91c1c;font-family:sans-serif;text-align:center';
    node.textContent = message;
    container.style.position = 'relative';
    container.append(node);
    this.nodes.push(node);
  }
}

/**
 * vue-for-here's HereTiltMarkerCanvas: while the plane is tilted or turned, the
 * non-tiled markers drawn upright on one `<canvas>` in screen space, every frame
 * (one `<img>` per marker froze the page with tens of thousands). Tiled markers
 * are in the raster layer, which tilts with the plane. Draw-only: taps go to the
 * map, which hit-tests markers in tilt-aware screen space.
 */
class TiltMarkerCanvas {
  private canvas: HTMLCanvasElement | null = null;
  private raf = 0;
  private readonly images = new Map<string, HTMLImageElement>();

  constructor(private readonly frame: HTMLElement, private readonly controller: HereMapViewController) {}

  start(): void {
    if (this.canvas) return;
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;z-index:600;pointer-events:none';
    this.frame.append(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return; }
    this.canvas = canvas;
    const draw = () => {
      if (this.canvas !== canvas) return;
      this.draw(canvas, ctx);
      this.raf = requestAnimationFrame(draw);
    };
    this.raf = requestAnimationFrame(draw);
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

  private draw(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
    const width = this.frame.clientWidth;
    const height = this.frame.clientHeight;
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
      // A marker running Drop / Bounce is drawn by the animation layer; not twice.
      .filter((marker) => marker.getAnimation() == null)
      .map((marker) => {
        const bitmapIcon = (marker.icon ?? createDefaultIcon()).toBitmapIcon();
        const screen = holder.toScreenOffset(marker.position);
        return { bitmapIcon, x: screen.x, y: screen.y, zIndex: marker.zIndex ?? 0 };
      })
      // markerDrawOrder read off the screen: zIndex, then nearer (lower), then left in front.
      .sort((a, b) => (a.zIndex - b.zIndex) || (a.y - b.y) || (b.x - a.x));
    for (const { bitmapIcon, x, y } of items) {
      const img = this.imageFor(bitmapIcon.url);
      if (!img) continue;
      const { width: w, height: h } = bitmapIcon.size;
      ctx.drawImage(img, x - bitmapIcon.anchor.x * w, y - bitmapIcon.anchor.y * h, w, h);
    }
  }
}
