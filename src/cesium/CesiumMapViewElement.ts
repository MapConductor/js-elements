import type { Viewer } from 'cesium';
import {
  RasterTilePreferenceKey,
  createMapCameraPosition,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  CesiumDesign,
  CesiumMapViewState,
  CesiumProvider,
  type CesiumConfig,
  type CesiumMapDesignType,
  type CesiumMapViewController,
  type CesiumMapViewStateInterface,
} from '@mapconductor/js-for-cesium';
import { registerCodec } from '@mapconductor/js-elements/codec';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import { CESIUM_DESIGN_CODEC, encodeCesiumDesign, type EncodedCesiumDesign } from './design';

/** Cesium `Viewer` constructor options, as react-for-cesium's `options` prop. */
export type CesiumViewerOptions = NonNullable<ConstructorParameters<typeof Viewer>[1]>;

const builtIn = new Map<string, CesiumDesign>();
for (const value of Object.values(CesiumDesign)) {
  if (value instanceof CesiumDesign) builtIn.set(value.id, value);
}

// The browser half of design.ts's codec: the built-in CesiumDesign (with its imagery) by id.
registerCodec<CesiumDesign>({
  name: CESIUM_DESIGN_CODEC,
  test: (v): v is CesiumDesign => v instanceof CesiumDesign,
  encode: encodeCesiumDesign,
  decode: (v) => {
    const { id } = v as EncodedCesiumDesign;
    const known = builtIn.get(id);
    if (known) return known;
    // An imagery provider cannot come from the server: an unknown id draws no imagery.
    // A design of one's own is set from a page script (`state.mapDesignType = ...`).
    console.warn(`MapConductor: unknown CesiumDesign "${id}"; drawn without base imagery.`);
    return new CesiumDesign({ id });
  },
});

/** What `<CesiumMapView>` sends: react-for-cesium's props, minus callbacks and state. */
export interface CesiumMapViewParams extends MapViewParams {
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: CesiumMapDesignType;
  options?: CesiumViewerOptions;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
}

type Controller = CesiumMapViewController & MapViewHostController;

/** CesiumProvider has no such error of its own (MapLibreProvider / AzureMapsProvider do). */
const DESTROYED_BEFORE_LOAD = new Error('MapConductor: the Cesium map was destroyed before it loaded');

/**
 * `<mc-cesium-map-view>`: react-for-cesium's `CesiumMapView` / vue-for-cesium's
 * view. The provider-independent steps are in MapViewElement; this adds what
 * the Cesium view adds: the Viewer options and the 256 px raster tile preference.
 * Cesium's static files come from CESIUM_BASE_URL (set in client.ts).
 */
export class CesiumMapViewElement extends MapViewElement<CesiumMapViewStateInterface, Controller, CesiumMapViewParams> {
  private provider: CesiumProvider | null = null;

  protected override createState(params: CesiumMapViewParams): CesiumMapViewStateInterface {
    return new CesiumMapViewState({
      id: params.stateId,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override registerEarlyServices(state: CesiumMapViewStateInterface): () => void {
    // Cesium's WebMercator imagery grid uses 256 CSS-pixel tiles: with the shared 512 px
    // default it picks the next level, and roads and labels draw half-sized (vue-for-cesium).
    state.serviceRegistry.put(RasterTilePreferenceKey, { preferredTileSize: 256 });
    return () => state.serviceRegistry.remove(RasterTilePreferenceKey);
  }

  protected override initializeMap(container: HTMLElement, state: CesiumMapViewStateInterface, params: CesiumMapViewParams): Promise<Controller> {
    // vue-for-cesium's wrapper clips the globe's widgets to the map.
    container.style.overflow = 'hidden';
    const provider = new CesiumProvider();
    this.provider = provider;
    const config: CesiumConfig = {
      container,
      // The provider moves the camera there itself (the state does not on connect).
      initCameraPosition: state.cameraPosition,
      mapDesignType: state.mapDesignType,
      options: params.options,
      markerTilingOptions: params.markerTilingOptions,
      polylineTilingOptions: params.polylineTilingOptions,
      circleTilingOptions: params.circleTilingOptions,
      minZoom: params.minZoom,
      maxZoom: params.maxZoom,
      restrictBounds: params.restrictBounds ?? undefined,
    };
    return provider.initialize(config).catch((error: unknown) => {
      // Destroyed while it was still placing the camera: not a failure.
      throw this.provider === provider ? error : DESTROYED_BEFORE_LOAD;
    }) as Promise<Controller>;
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return error === DESTROYED_BEFORE_LOAD;
  }

  protected override destroyMap(): void {
    // Design changes are applied live (the state's setter): the viewer is only
    // destroyed when the element leaves the page.
    this.provider?.destroy();
    this.provider = null;
  }
}
