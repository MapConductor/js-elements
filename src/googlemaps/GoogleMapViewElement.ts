import {
  createMapCameraPosition,
  type CircleTilingOptions,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
  type PolylineTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  GoogleMapProvider,
  GoogleMapProvider2D,
  GoogleMapViewState,
  type GoogleMapConfig,
  type GoogleMapDesignType,
  type GoogleMapViewController,
  type GoogleMapViewController2D,
  type GoogleMapViewStateInterface,
} from '@mapconductor/js-for-googlemaps';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import './design';

/** What `<GoogleMapView>` sends: react-for-googlemaps's GoogleMapViewProps, minus callbacks and state. */
export interface GoogleMapViewParams extends MapViewParams {
  apiKey?: string;
  /** A Cloud map ID. The 3D view needs one; the 2D view draws Advanced Markers with one. */
  mapId?: string;
  /** Maps JS API version (`weekly`, `beta`, `alpha`, ...). */
  version?: string;
  /** Comma-separated Maps JS API libraries to load (e.g. `"maps3d"`). */
  libraries?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: GoogleMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  polylineTilingOptions?: PolylineTilingOptions;
  circleTilingOptions?: CircleTilingOptions;
}

type Controller = (GoogleMapViewController | GoogleMapViewController2D) & MapViewHostController;
/** js-for-googlemaps does not export `GoogleMapConfig2D`; this is its shape (as vue-for-googlemaps does). */
type GoogleMapConfig2D = Parameters<GoogleMapProvider2D['initialize']>[0];

const MISSING_API_KEY_MESSAGE =
  'Google Maps API key is required. Pass apiKey to <GoogleMapView>, or set PUBLIC_GOOGLE_MAPS_API_KEY in the site\'s environment.';

/** Map3DElement takes only these map modes (react-for-googlemaps's GoogleMapView throws the same). */
const MAP3D_DESIGNS = ['ROADMAP', 'HYBRID', 'SATELLITE'] as const;

/**
 * What a provider destroyed before it loaded rejects with. The Google providers
 * have no isDestroyedBeforeLoad; the Vue / React views drop that error with a
 * `cancelled` flag, this does the same with the provider it was started on.
 */
const DESTROYED_BEFORE_LOAD = new Error('Google Maps was destroyed before it loaded');

/**
 * `<mc-google-map-view>`: react-for-googlemaps's `GoogleMapView` (3D,
 * Map3DElement) / vue-for-googlemaps's view; `-2d` its `GoogleMapView2D`
 * (google.maps.Map). The two differ in the provider and the config, as in
 * vue-for-googlemaps's `defineGoogleMapView(mode)`. The provider-independent
 * steps are in MapViewElement; this adds the API key and those two points.
 *
 * Polyline / circle tiling only applies to 2D: the 3D controller draws every
 * polyline itself and has no setters, which MapViewElement calls optionally.
 */
export class GoogleMapViewElement extends MapViewElement<GoogleMapViewStateInterface, Controller, GoogleMapViewParams> {
  protected mode: '3d' | '2d' = '3d';
  private provider: GoogleMapProvider | GoogleMapProvider2D | null = null;
  private errorNode: HTMLElement | null = null;

  protected override createState(params: GoogleMapViewParams): GoogleMapViewStateInterface {
    return new GoogleMapViewState({
      id: params.stateId,
      apiKey: params.apiKey,
      mapId: params.mapId,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override initializeMap(container: HTMLElement, state: GoogleMapViewStateInterface, params: GoogleMapViewParams): Promise<Controller> {
    const apiKey = state.apiKey?.trim();
    if (!apiKey) {
      this.showError(container, MISSING_API_KEY_MESSAGE);
      return Promise.reject(new Error(MISSING_API_KEY_MESSAGE));
    }
    const libraries = params.libraries?.split(',') || [];
    let initializing: Promise<unknown>;
    let provider: GoogleMapProvider | GoogleMapProvider2D;
    if (this.mode === '3d') {
      const mapDesignType = state.mapDesignType.getValue().toUpperCase();
      if (!(MAP3D_DESIGNS as readonly string[]).includes(mapDesignType)) {
        return Promise.reject(new Error('Map3D supports only following mapDesignTypes: ROADMAP, HYBRID, and SATELLITE.'));
      }
      const config: GoogleMapConfig = {
        container,
        apiKey,
        mapId: params.mapId,
        initCameraPosition: state.cameraPosition,
        mapDesignType: mapDesignType as GoogleMapConfig['mapDesignType'],
        markerTilingOptions: params.markerTilingOptions,
        version: params.version,
        libraries,
        minZoom: params.minZoom,
        maxZoom: params.maxZoom,
        restrictBounds: params.restrictBounds ?? undefined,
      };
      const p3d = new GoogleMapProvider();
      provider = p3d;
      initializing = p3d.initialize(config);
    } else {
      const config: GoogleMapConfig2D = {
        container,
        apiKey,
        mapId: params.mapId,
        initCameraPosition: state.cameraPosition,
        mapDesignType: state.mapDesignType.getValue(),
        markerTilingOptions: params.markerTilingOptions,
        polylineTilingOptions: params.polylineTilingOptions,
        circleTilingOptions: params.circleTilingOptions,
        version: params.version,
        libraries,
        minZoom: params.minZoom,
        maxZoom: params.maxZoom,
        restrictBounds: params.restrictBounds ?? undefined,
      };
      const p2d = new GoogleMapProvider2D();
      provider = p2d;
      initializing = p2d.initialize(config);
    }
    this.provider = provider;
    return initializing.then(
      (ctrl) => ctrl as Controller,
      (error: unknown) => {
        throw this.provider === provider ? error : DESTROYED_BEFORE_LOAD;
      },
    );
  }

  protected override destroyMap(): void {
    this.provider?.destroy();
    this.provider = null;
    this.errorNode?.remove();
    this.errorNode = null;
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return error === DESTROYED_BEFORE_LOAD;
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

export class GoogleMapView2DElement extends GoogleMapViewElement {
  protected override mode: '3d' | '2d' = '2d';
}
