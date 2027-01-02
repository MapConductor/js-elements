import Zoom from '@arcgis/core/widgets/Zoom';
import {
  RasterTilePreferenceKey,
  createMapCameraPosition,
  type CircleTilingOptions,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
  type PolylineTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  ArcGISMapProvider,
  ArcGISMapViewState,
  type ArcGISConfig,
  type ArcGISDesignTypeInterface,
  type ArcGISMapViewController,
  type ArcGISMapViewStateInterface,
} from '@mapconductor/js-for-arcgis';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import { mountAttribution } from './attribution';
import './design';

/** What `<ArcGISMapView>` sends: react-for-arcgis's props, minus callbacks and state. */
export interface ArcGISMapViewParams extends MapViewParams {
  apiKey?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: ArcGISDesignTypeInterface;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  polylineTilingOptions?: PolylineTilingOptions;
  circleTilingOptions?: CircleTilingOptions;
}

type Controller = ArcGISMapViewController & MapViewHostController;

const MISSING_API_KEY_MESSAGE =
  'ArcGIS API key is required. Pass apiKey to <ArcGISMapView>, or set PUBLIC_ARCGIS_API_KEY in the site\'s environment.';

const ROOT_STYLE_ID = 'mapconductor-arcgis-view-root-style';

/** vue-for-arcgis's ensureArcGISViewRootStyle: the same rules. */
function ensureRootStyle(): void {
  if (document.getElementById(ROOT_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = ROOT_STYLE_ID;
  style.textContent = `
.esri-view .esri-view-root {
  flex: unset;
  height: 100%;
}
/* With flex unset the root takes its content's width (none) in this element's plane. */
.mapconductor-arcgis-plane .esri-view-root {
  width: 100%;
}
/*
  2D shows tilt by tilting the map's container with CSS, so the Esri UI inside view.ui
  would be squashed with it and pushed off screen by the 200% size. The zoom widget is
  mounted again outside the transform; hide the default one. (The view's attribution is
  not in view.ui since @arcgis/core 5.x: see mountAttribution.)
*/
.mapconductor-arcgis-2d-plane .esri-ui {
  display: none;
}
`;
  document.head.appendChild(style);
}

/**
 * `<mc-arcgis-map-view>`: react-for-arcgis's `ArcGISMapView` / vue-for-arcgis's
 * view. The provider-independent steps are in MapViewElement; this adds what
 * the ArcGIS view adds: the API key, the 2D tilt plane and its widgets, and the
 * 3D view's tile size preference.
 */
export class ArcGISMapViewElement extends MapViewElement<ArcGISMapViewStateInterface, Controller, ArcGISMapViewParams> {
  /** `<mc-arcgis-map-view>` is the 3D SceneView; `-2d` the 2D MapView (react-for-arcgis's `useSceneView`). */
  protected useSceneView = true;
  private provider: ArcGISMapProvider | null = null;
  /** 2D only: the tilted plane the view is drawn on, and the frame around it. */
  private plane: HTMLElement | null = null;
  private frameNodes: HTMLElement[] = [];

  protected override createState(params: ArcGISMapViewParams): ArcGISMapViewStateInterface {
    return new ArcGISMapViewState({
      id: params.stateId,
      apiKey: params.apiKey,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override registerEarlyServices(state: ArcGISMapViewStateInterface): () => void {
    // The 3D SceneView picks levels assuming 256 px tiles: a 512 px tile makes it fetch one
    // level deeper, four times the tiles (vue-for-arcgis). 2D has no preference.
    if (!this.useSceneView) return () => {};
    state.serviceRegistry.put(RasterTilePreferenceKey, { preferredTileSize: 256 });
    return () => state.serviceRegistry.remove(RasterTilePreferenceKey);
  }

  protected override initializeMap(container: HTMLElement, state: ArcGISMapViewStateInterface, params: ArcGISMapViewParams): Promise<Controller> {
    ensureRootStyle();
    const apiKey = state.apiKey?.trim();
    if (!apiKey) {
      this.showError(container, MISSING_API_KEY_MESSAGE);
      return Promise.reject(new Error(MISSING_API_KEY_MESSAGE));
    }
    // The view goes on a plane of its own, clipped by `container`: 2D tilts the plane.
    container.style.position = 'relative';
    container.style.overflow = 'hidden';
    const plane = document.createElement('div');
    plane.style.cssText = 'position:absolute;inset:0';
    plane.className = this.useSceneView ? 'mapconductor-arcgis-plane' : 'mapconductor-arcgis-plane mapconductor-arcgis-2d-plane';
    container.append(plane);
    this.plane = plane;

    const provider = new ArcGISMapProvider();
    this.provider = provider;
    const config: ArcGISConfig = {
      container: plane,
      initCameraPosition: state.cameraPosition,
      mapDesignType: state.mapDesignType,
      markerTilingOptions: params.markerTilingOptions,
      polylineTilingOptions: params.polylineTilingOptions,
      circleTilingOptions: params.circleTilingOptions,
      apiKey,
      useSceneView: this.useSceneView,
      minZoom: params.minZoom,
      maxZoom: params.maxZoom,
      restrictBounds: params.restrictBounds ?? undefined,
    };
    return provider.initialize(config).catch((error: unknown) => {
      this.showError(container, error instanceof Error ? error.message : String(error));
      throw error;
    }) as Promise<Controller>;
  }

  protected override destroyMap(): void {
    this.provider?.destroy();
    this.provider = null;
    this.plane?.remove();
    this.plane = null;
    for (const node of this.frameNodes.splice(0)) node.remove();
  }

  protected override onControllerReady(controller: Controller): () => void {
    const view = controller.holder.map;
    if (view.type !== '2d') return () => {};
    // A 2D MapView has no camera pitch: tilt the plane with CSS `rotateX` (as vue-for-arcgis,
    // vue-for-leaflet and vue-for-openlayers do). A negative tilt is shown by
    // ArcGIS2DTiltEmulation moving the centre forward, so the angle drawn is always positive.
    controller.onVisualTiltChanged = (tilt) => this.tiltPlane(controller, tilt);
    this.tiltPlane(controller, 0);

    // The Esri UI (zoom, attribution) mounted outside the transform, where view.ui
    // would put it: zoom top left, attribution along the bottom. Esri's terms require
    // the attribution, so it is always shown.
    const frame = this.plane?.parentElement;
    if (!frame) return () => {};
    const zoomNode = this.frameNode(frame, 'position:absolute;top:15px;left:15px;z-index:2');
    const attributionNode = this.frameNode(frame, 'position:absolute;left:0;right:0;bottom:0;z-index:2');
    const zoom = new Zoom({ view, container: zoomNode });
    const unmountAttribution = mountAttribution(view, attributionNode);
    return () => {
      controller.onVisualTiltChanged = null;
      zoom.destroy();
      unmountAttribution();
    };
  }

  /**
   * The plane is grown to 200% (= 1 / cos(60°)) before it is turned, so that it still
   * covers the frame, and clipped by the frame. No CSS perspective: in an orthographic
   * view the turned plane is `2 * cos(60°) = 1.0` high, exactly the frame.
   */
  private tiltPlane(controller: Controller, tilt: number): void {
    const plane = this.plane;
    if (!plane) return;
    const degrees = Math.min(Math.abs(tilt), 60);
    // The holder maps the plane's points to the frame's with the same angle as drawn.
    controller.holder.planeTiltDegrees = degrees;
    plane.style.cssText = degrees
      ? 'position:absolute;left:50%;top:50%;width:200%;height:200%;' +
        `transform:translate(-50%, -50%) rotateX(${degrees}deg);transform-origin:50% 50%;` +
        'transform-style:flat;will-change:transform;backface-visibility:hidden'
      : 'position:absolute;inset:0';
    this.queueLayout();
  }

  private frameNode(frame: HTMLElement, style: string): HTMLElement {
    const node = document.createElement('div');
    node.style.cssText = style;
    frame.append(node);
    this.frameNodes.push(node);
    return node;
  }

  /** vue-for-arcgis's alert: the reason the map is not there, in its place. */
  private showError(container: HTMLElement, message: string): void {
    const node = document.createElement('div');
    node.setAttribute('role', 'alert');
    node.style.cssText =
      'position:absolute;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;' +
      'padding:24px;box-sizing:border-box;background:#fff;color:#b91c1c;font-family:sans-serif;text-align:center';
    node.textContent = message;
    container.style.position = 'relative';
    container.append(node);
    this.frameNodes.push(node);
  }
}

export class ArcGISMapView2DElement extends ArcGISMapViewElement {
  protected override useSceneView = false;
}
