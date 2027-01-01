import {
  createMapCameraPosition,
  type CircleTilingOptions,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
  type PolylineTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  TomTomProvider,
  TomTomViewState,
  type TomTomConfig,
  type TomTomMapDesignType,
  type TomTomViewController,
  type TomTomViewStateInterface,
} from '@mapconductor/js-for-tomtom';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import './design';

/** What `<TomTomMapView>` sends: react-for-tomtom's props, minus callbacks and state. */
export interface TomTomMapViewParams extends MapViewParams {
  apiKey?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: TomTomMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  polylineTilingOptions?: PolylineTilingOptions;
  circleTilingOptions?: CircleTilingOptions;
}

type Controller = TomTomViewController & MapViewHostController;

const MISSING_API_KEY_MESSAGE =
  'TomTom API key is required. Pass apiKey to <TomTomMapView>, or set PUBLIC_TOMTOM_API_KEY in the site\'s environment.';

/**
 * `<mc-tomtom-map-view>`: react-for-tomtom's `InternalTomTomMapView` /
 * vue-for-tomtom's view. The provider-independent steps are in MapViewElement;
 * this adds what the TomTom view adds: the API key (the Orbis map's `key`) and
 * the design's Orbis style. The MapLibre worker is registered by client.ts.
 */
export class TomTomMapViewElement extends MapViewElement<TomTomViewStateInterface, Controller, TomTomMapViewParams> {
  private provider: TomTomProvider | null = null;
  private nodes: HTMLElement[] = [];

  protected override createState(params: TomTomMapViewParams): TomTomViewStateInterface {
    return new TomTomViewState({
      id: params.stateId,
      apiKey: params.apiKey,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override initializeMap(container: HTMLElement, state: TomTomViewStateInterface, params: TomTomMapViewParams): Promise<Controller> {
    const apiKey = state.apiKey?.trim();
    if (!apiKey) {
      this.showError(container, MISSING_API_KEY_MESSAGE);
      return Promise.reject(new Error(MISSING_API_KEY_MESSAGE));
    }
    const provider = new TomTomProvider();
    this.provider = provider;
    const config: TomTomConfig = {
      container,
      apiKey,
      style: state.mapDesignType.style,
      maxZoom: params.maxZoom,
      minZoom: params.minZoom,
      restrictBounds: params.restrictBounds ?? undefined,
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
    for (const node of this.nodes.splice(0)) node.remove();
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return TomTomProvider.isDestroyedBeforeLoad(error);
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
 * TomTom Orbis renders Web Mercator only: the same map as `<mc-tomtom-map-view>`,
 * kept as its own element for parity with react-for-tomtom's TomTomMapView2D
 * (a custom element needs a class of its own).
 */
export class TomTomMapView2DElement extends TomTomMapViewElement {}
