import {
  RasterTilePreferenceKey,
  createMapCameraPosition,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  MapKitMapDesign,
  MapKitProvider,
  MapKitViewState,
  type MapKitConfig,
  type MapKitMapDesignTypeInterface,
  type MapKitViewController,
  type MapKitViewStateInterface,
} from '@mapconductor/js-for-mapkit';
import { registerCodec } from '@mapconductor/js-elements/codec';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import { MAPKIT_MAP_DESIGN_CODEC, encodeMapKitMapDesign, type EncodedMapKitMapDesign } from './design';

const builtIn = new Map<string, MapKitMapDesign>();
for (const value of Object.values(MapKitMapDesign)) {
  if (value instanceof MapKitMapDesign) builtIn.set(value.id, value);
}

// The browser half of design.ts's codec: the real MapKitMapDesign back from what the server wrote.
registerCodec<MapKitMapDesign>({
  name: MAPKIT_MAP_DESIGN_CODEC,
  test: (v): v is MapKitMapDesign => v instanceof MapKitMapDesign,
  encode: encodeMapKitMapDesign,
  decode: (v) => {
    const { id, attributionRules } = v as EncodedMapKitMapDesign;
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (known && JSON.stringify(known.attributionRules) === JSON.stringify(attributionRules ?? [])) return known;
    // Any other id draws as Standard (MapKitMapDesign.toMapType), as in React / Vue.
    return new MapKitMapDesign(id, attributionRules ?? []);
  },
});

/** What `<MapKitMapView>` sends: react-for-mapkit's props, minus callbacks and state. */
export interface MapKitMapViewParams extends MapViewParams {
  token?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: MapKitMapDesignTypeInterface;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
}

type Controller = MapKitViewController & MapViewHostController;

/** MapKitProvider has no such error of its own (MapLibreProvider / AzureMapsProvider do). */
const DESTROYED_BEFORE_LOAD = new Error('MapConductor: the MapKit map was destroyed before it loaded');

const MISSING_TOKEN_MESSAGE =
  'A MapKit JS authorization token is required. Pass token to <MapKitMapView>, ' +
  'or set PUBLIC_MAPKIT_TOKEN in the site\'s environment.';

/**
 * `<mc-mapkit-map-view>`: react-for-mapkit's `MapKitMapView` / vue-for-mapkit's
 * view. The provider-independent steps are in MapViewElement; this adds what
 * the MapKit view adds: the authorization token (MapKitProvider loads MapKit JS
 * with it) and the 256 px raster tile preference.
 */
export class MapKitMapViewElement extends MapViewElement<MapKitViewStateInterface, Controller, MapKitMapViewParams> {
  private provider: MapKitProvider | null = null;
  private alerts: HTMLElement[] = [];

  protected override createState(params: MapKitMapViewParams): MapKitViewStateInterface {
    return new MapKitViewState({
      id: params.stateId,
      token: params.token,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override registerEarlyServices(state: MapKitViewStateInterface): () => void {
    // MapKit JS lays TileOverlay images out on a 256 CSS-pixel grid: with the shared
    // 512 px default it requests the next level, and labels draw half-sized (vue-for-mapkit).
    state.serviceRegistry.put(RasterTilePreferenceKey, { preferredTileSize: 256 });
    return () => state.serviceRegistry.remove(RasterTilePreferenceKey);
  }

  protected override initializeMap(container: HTMLElement, state: MapKitViewStateInterface, params: MapKitMapViewParams): Promise<Controller> {
    // The state's token is readonly: React re-creates the map when it changes,
    // Vue (and this element) create it once.
    const token = state.token?.trim();
    if (!token) {
      this.showError(container, MISSING_TOKEN_MESSAGE);
      return Promise.reject(new Error(MISSING_TOKEN_MESSAGE));
    }
    const provider = new MapKitProvider();
    this.provider = provider;
    const config: MapKitConfig = {
      container,
      token,
      initCameraPosition: state.cameraPosition,
      mapDesignType: state.mapDesignType,
      markerTilingOptions: params.markerTilingOptions,
      polylineTilingOptions: params.polylineTilingOptions,
      circleTilingOptions: params.circleTilingOptions,
      minZoom: params.minZoom,
      maxZoom: params.maxZoom,
      restrictBounds: params.restrictBounds ?? undefined,
    };
    return provider.initialize(config).then(
      (ctrl) => {
        // MapKitProvider has no destroyed-before-ready guard: removed while MapKit JS
        // was loading, it still makes the map. Destroy that one.
        if (this.provider !== provider) {
          provider.destroy();
          throw DESTROYED_BEFORE_LOAD;
        }
        return ctrl as Controller;
      },
      (error: unknown) => {
        if (this.provider !== provider) throw DESTROYED_BEFORE_LOAD;
        this.showError(container, error instanceof Error ? error.message : String(error));
        throw error;
      },
    );
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return error === DESTROYED_BEFORE_LOAD;
  }

  protected override destroyMap(): void {
    this.provider?.destroy();
    this.provider = null;
    for (const node of this.alerts.splice(0)) node.remove();
  }

  /** vue-for-mapkit's alert: the reason the map is not there, in its place. */
  private showError(container: HTMLElement, message: string): void {
    const node = document.createElement('div');
    node.setAttribute('role', 'alert');
    node.style.cssText =
      'position:absolute;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;' +
      'padding:24px;box-sizing:border-box;background:#fff;color:#b91c1c;font-family:sans-serif;text-align:center';
    node.textContent = message;
    container.style.position = 'relative';
    container.append(node);
    this.alerts.push(node);
  }
}
