import {
  BLANK_MAP_STYLE,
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
  type PolygonTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  MapLibreDesign,
  MapLibreProvider,
  MapLibreViewState,
  type MapLibreConfig,
  type MapLibreViewController,
  type MapLibreViewStateInterface,
} from '@mapconductor/js-for-maplibre';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import type { StyleSpecification } from 'maplibre-gl';
import './design';

/** What `<MapLibreMapView>` sends: react-for-maplibre's props, minus callbacks and state. */
export interface MapLibreMapViewParams extends MapViewParams {
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: MapLibreDesign;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  polygonTilingOptions?: PolygonTilingOptions;
  projection?: MapProjection;
}

type Controller = MapLibreViewController & MapViewHostController;

/**
 * `<mc-maplibre-map-view>`: react-for-maplibre's `InternalMapLibreMapView` /
 * vue-for-maplibre's view. The provider-independent steps are in
 * MapViewElement; this adds what the MapLibre view adds, in the same order.
 */
export class MapLibreMapViewElement extends MapViewElement<MapLibreViewStateInterface, Controller, MapLibreMapViewParams> {
  private provider: MapLibreProvider | null = null;
  /** Set by the element name: `mc-maplibre-map-view-2d` defaults to Mercator, as MapLibreMapView2D does. */
  protected defaultProjection: MapProjection = MapProjection.Globe;

  /** Changes the projection at run time (the `projection` prop in React / Vue). */
  set projection(value: MapProjection | undefined) { this.updateParams({ projection: value }); }

  protected override createState(params: MapLibreMapViewParams): MapLibreViewStateInterface {
    return new MapLibreViewState({
      id: params.stateId,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override registerEarlyServices(state: MapLibreViewStateInterface): () => void {
    // MapLibre draws vector styles natively: registered before the map is ready,
    // so a layer reading the registry on the ready update finds it.
    state.serviceRegistry.put(
      VectorStyleSupportKey,
      new VectorStyleAsDesign(state, (style, key, rules) => new MapLibreDesign(key, style, rules)),
    );
    return () => state.serviceRegistry.remove(VectorStyleSupportKey);
  }

  protected override initializeMap(container: HTMLElement, state: MapLibreViewStateInterface, params: MapLibreMapViewParams): Promise<Controller> {
    const provider = new MapLibreProvider();
    this.provider = provider;
    // `None` is handed over as the style object (a `data:` URL is rejected).
    const style =
      state.mapDesignType.id === MapLibreDesign.None.id
        ? (BLANK_MAP_STYLE as StyleSpecification)
        : (state.mapDesignType.styleJsonURL as string | StyleSpecification);
    const config: MapLibreConfig = {
      container,
      style,
      maxZoom: params.maxZoom,
      minZoom: params.minZoom,
      restrictBounds: params.restrictBounds ?? undefined,
      projection: params.projection ?? this.defaultProjection,
      initCameraPosition: state.cameraPosition,
      markerTilingOptions: params.markerTilingOptions,
      polylineTilingOptions: params.polylineTilingOptions,
      circleTilingOptions: params.circleTilingOptions,
      polygonTilingOptions: params.polygonTilingOptions,
    };
    return provider.initialize(config) as Promise<Controller>;
  }

  protected override destroyMap(): void {
    this.provider?.destroy();
    this.provider = null;
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return MapLibreProvider.isDestroyedBeforeLoad(error);
  }

  protected override applyParams(controller: Controller): void {
    super.applyParams(controller);
    controller.setProjection(this.params.projection ?? this.defaultProjection);
  }

  /** useVectorStyleMutationSupport: this renderer can change a loaded style in place. */
  protected override onControllerReady(controller: Controller, state: MapLibreViewStateInterface): () => void {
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
}

export class MapLibreMapView2DElement extends MapLibreMapViewElement {
  protected override defaultProjection: MapProjection = MapProjection.Mercator;
}
