import {
  MapProjection,
  VectorStyleAsDesign,
  VectorStyleSupportKey,
  applyStyleMutations,
  createMapCameraPosition,
  StyleMutationStore,
  VectorStyleMutationSupportKey,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  MapTilerDesign,
  MapTilerProvider,
  MapTilerViewState,
  type MapTilerConfig,
  type MapTilerMapDesignType,
  type MapTilerViewController,
  type MapTilerViewStateInterface,
} from '@mapconductor/js-for-maptiler';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import './design';

/** What `<MapTilerMapView>` sends: react-for-maptiler's MapTilerMapViewProps, minus callbacks and state. */
export interface MapTilerMapViewParams extends MapViewParams {
  apiKey?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: MapTilerMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  projection?: MapProjection;
}

type Controller = MapTilerViewController & MapViewHostController;

const MISSING_API_KEY_MESSAGE =
  'MapTiler API key is required. Pass apiKey to <MapTilerMapView>, or set PUBLIC_MAPTILER_API_KEY in the site\'s environment.';

/**
 * `<mc-maptiler-map-view>`: react-for-maptiler's `InternalMapTilerMapView` /
 * vue-for-maptiler's view. The provider-independent steps are in
 * MapViewElement; this adds what the MapTiler view adds, in the same order:
 * MapLibre's (MapTiler renders through it) plus the API key.
 */
export class MapTilerMapViewElement extends MapViewElement<MapTilerViewStateInterface, Controller, MapTilerMapViewParams> {
  private provider: MapTilerProvider | null = null;
  private errorNode: HTMLElement | null = null;
  /** Set by the element name: `mc-maptiler-map-view-2d` defaults to Mercator, as MapTilerMapView2D does. */
  protected defaultProjection: MapProjection = MapProjection.Globe;

  /** Changes the projection at run time (the `projection` prop in React / Vue). */
  set projection(value: MapProjection | undefined) { this.updateParams({ projection: value }); }

  protected override createState(params: MapTilerMapViewParams): MapTilerViewStateInterface {
    return new MapTilerViewState({
      id: params.stateId,
      apiKey: params.apiKey,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override registerEarlyServices(state: MapTilerViewStateInterface): () => void {
    // MapTiler (MapLibre) draws vector styles natively: registered before the map is
    // ready, so a layer reading the registry on the ready update finds it.
    state.serviceRegistry.put(
      VectorStyleSupportKey,
      new VectorStyleAsDesign(state, (style, key, rules) => new MapTilerDesign(key, key, rules, style)),
    );
    return () => state.serviceRegistry.remove(VectorStyleSupportKey);
  }

  protected override initializeMap(container: HTMLElement, state: MapTilerViewStateInterface, params: MapTilerMapViewParams): Promise<Controller> {
    const apiKey = state.apiKey?.trim();
    const design = state.mapDesignType;
    // Only a MapTiler Cloud map needs the key: a design with a style of its own,
    // and `None` (a blank style), load without one.
    if (!apiKey && design.style === undefined && design.styleId !== MapTilerDesign.None.styleId) {
      this.showError(container, MISSING_API_KEY_MESSAGE);
      return Promise.reject(new Error(MISSING_API_KEY_MESSAGE));
    }
    const provider = new MapTilerProvider();
    this.provider = provider;
    const config: MapTilerConfig = {
      container,
      apiKey,
      styleId: design.styleId,
      style: design.style as MapTilerConfig['style'],
      maxZoom: params.maxZoom,
      minZoom: params.minZoom,
      restrictBounds: params.restrictBounds ?? undefined,
      projection: params.projection ?? this.defaultProjection,
      initCameraPosition: state.cameraPosition,
      markerTilingOptions: params.markerTilingOptions,
      polylineTilingOptions: params.polylineTilingOptions,
      circleTilingOptions: params.circleTilingOptions,
    };
    return provider.initialize(config) as Promise<Controller>;
  }

  protected override destroyMap(): void {
    this.provider?.destroy();
    this.provider = null;
    this.errorNode?.remove();
    this.errorNode = null;
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return MapTilerProvider.isDestroyedBeforeLoad(error);
  }

  protected override applyParams(controller: Controller): void {
    super.applyParams(controller);
    controller.setProjection(this.params.projection ?? this.defaultProjection);
  }

  /** useVectorStyleMutationSupport: this renderer can change a loaded style in place. */
  protected override onControllerReady(controller: Controller, state: MapTilerViewStateInterface): () => void {
    const glMap = controller.getMap();
    const store = new StyleMutationStore((mutations) => applyStyleMutations(glMap, mutations));
    state.serviceRegistry.put(VectorStyleMutationSupportKey, store);
    let loaded = Boolean(glMap.isStyleLoaded());
    const onStyleData = () => {
      const now = Boolean(glMap.isStyleLoaded());
      if (now && !loaded) {
        store.onStyleLoaded();
        controller.notifyStyleLoaded?.();
      }
      loaded = now;
    };
    glMap.on('styledata', onStyleData);
    return () => {
      glMap.off('styledata', onStyleData);
      state.serviceRegistry.remove(VectorStyleMutationSupportKey);
    };
  }

  /** As the ArcGIS map view: the reason the map is not there, in its place. */
  private showError(container: HTMLElement, message: string): void {
    const node = document.createElement('div');
    node.setAttribute('role', 'alert');
    node.style.cssText =
      'position:absolute;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;' +
      'padding:24px;box-sizing:border-box;background:#fff;color:#b91c1c;font-family:sans-serif;text-align:center';
    node.textContent = message;
    container.style.position = 'relative';
    container.append(node);
    this.errorNode = node;
  }
}

export class MapTilerMapView2DElement extends MapTilerMapViewElement {
  protected override defaultProjection: MapProjection = MapProjection.Mercator;
}
