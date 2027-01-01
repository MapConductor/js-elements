import {
  createMapCameraPosition,
  type CircleTilingOptions,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
  type PolylineTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  LongdoProvider,
  LongdoViewState,
  type LongdoConfig,
  type LongdoMapDesignType,
  type LongdoViewController,
  type LongdoViewStateInterface,
} from '@mapconductor/js-for-longdo';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import './design';

/** What `<LongdoMapView>` sends: react-for-longdo's props, minus callbacks and state. */
export interface LongdoMapViewParams extends MapViewParams {
  apiKey?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: LongdoMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  polylineTilingOptions?: PolylineTilingOptions;
  circleTilingOptions?: CircleTilingOptions;
}

type Controller = LongdoViewController & MapViewHostController;

const MISSING_API_KEY_MESSAGE =
  'Longdo Map API key is required. Pass apiKey to <LongdoMapView>, or set PUBLIC_LONGDO_API_KEY in the site\'s environment.';

/**
 * `<mc-longdo-map-view>`: react-for-longdo's `InternalLongdoMapView` /
 * vue-for-longdo's view. The provider-independent steps are in MapViewElement;
 * this adds what the Longdo view adds: the API key and the design's base layer.
 * js-for-longdo loads the Longdo Map API3 script with the key (loadLongdo), and
 * keeps the deck.gl / luma.gl globals that script brings apart from the page's.
 * The React view recreates the map when `state.apiKey` changes; here, as in Vue,
 * the key is read once, when the map is created.
 */
export class LongdoMapViewElement extends MapViewElement<LongdoViewStateInterface, Controller, LongdoMapViewParams> {
  private provider: LongdoProvider | null = null;
  private nodes: HTMLElement[] = [];

  protected override createState(params: LongdoMapViewParams): LongdoViewStateInterface {
    return new LongdoViewState({
      id: params.stateId,
      apiKey: params.apiKey,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override initializeMap(container: HTMLElement, state: LongdoViewStateInterface, params: LongdoMapViewParams): Promise<Controller> {
    const apiKey = state.apiKey?.trim();
    if (!apiKey) {
      this.showError(container, MISSING_API_KEY_MESSAGE);
      return Promise.reject(new Error(MISSING_API_KEY_MESSAGE));
    }
    const provider = new LongdoProvider();
    this.provider = provider;
    const config: LongdoConfig = {
      container,
      apiKey,
      layerName: state.mapDesignType.layerName,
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
    return LongdoProvider.isDestroyedBeforeLoad(error);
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
 * Longdo Map API3 renders Web Mercator only: the same map as `<mc-longdo-map-view>`,
 * kept as its own element for parity with react-for-longdo's LongdoMapView2D
 * (a custom element needs a class of its own).
 */
export class LongdoMapView2DElement extends LongdoMapViewElement {}
