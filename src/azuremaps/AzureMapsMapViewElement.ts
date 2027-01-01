import {
  createMapCameraPosition,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  AzureMapsDesign,
  AzureMapsProvider,
  AzureMapsViewState,
  type AzureMapsConfig,
  type AzureMapsMapDesignType,
  type AzureMapsViewController,
  type AzureMapsViewStateInterface,
} from '@mapconductor/js-for-azuremaps';
import { registerCodec } from '@mapconductor/js-elements/codec';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import { AZURE_MAPS_DESIGN_CODEC, encodeAzureMapsDesign, type EncodedAzureMapsDesign } from './design';

const builtIn = new Map<string, AzureMapsDesign>();
for (const value of Object.values(AzureMapsDesign)) {
  if (value instanceof AzureMapsDesign) builtIn.set(value.id, value);
}

// The browser half of design.ts's codec: the real AzureMapsDesign back from what the server wrote.
registerCodec<AzureMapsDesign>({
  name: AZURE_MAPS_DESIGN_CODEC,
  test: (v): v is AzureMapsDesign => v instanceof AzureMapsDesign,
  encode: encodeAzureMapsDesign,
  decode: (v) => {
    const { id, style, attributionRules } = v as EncodedAzureMapsDesign;
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (known && known.style === style && JSON.stringify(known.attributionRules) === JSON.stringify(attributionRules ?? [])) {
      return known;
    }
    return new AzureMapsDesign(id, style, attributionRules ?? []);
  },
});

/** What `<AzureMapsMapView>` sends: react-for-azuremaps's props, minus callbacks and state. */
export interface AzureMapsMapViewParams extends MapViewParams {
  subscriptionKey?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: AzureMapsMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
}

type Controller = AzureMapsViewController & MapViewHostController;

const MISSING_KEY_MESSAGE =
  'An Azure Maps subscription key is required. Pass subscriptionKey to <AzureMapsMapView>, ' +
  'or set PUBLIC_AZURE_MAPS_SUBSCRIPTION_KEY in the site\'s environment.';

/**
 * `<mc-azuremaps-map-view>`: react-for-azuremaps's `AzureMapsMapView` /
 * vue-for-azuremaps's view. The provider-independent steps are in
 * MapViewElement; this adds what the Azure Maps view adds: the subscription
 * key (and the message in the map's place without one).
 */
export class AzureMapsMapViewElement extends MapViewElement<AzureMapsViewStateInterface, Controller, AzureMapsMapViewParams> {
  private provider: AzureMapsProvider | null = null;
  private alerts: HTMLElement[] = [];

  protected override createState(params: AzureMapsMapViewParams): AzureMapsViewStateInterface {
    return new AzureMapsViewState({
      id: params.stateId,
      subscriptionKey: params.subscriptionKey,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override initializeMap(container: HTMLElement, state: AzureMapsViewStateInterface, params: AzureMapsMapViewParams): Promise<Controller> {
    // The state's key is readonly: React re-creates the map when it changes,
    // Vue (and this element) create it once.
    const subscriptionKey = state.subscriptionKey?.trim();
    if (!subscriptionKey) {
      this.showError(container, MISSING_KEY_MESSAGE);
      return Promise.reject(new Error(MISSING_KEY_MESSAGE));
    }
    const provider = new AzureMapsProvider();
    this.provider = provider;
    const config: AzureMapsConfig = {
      container,
      subscriptionKey,
      style: state.mapDesignType.style,
      initCameraPosition: state.cameraPosition,
      markerTilingOptions: params.markerTilingOptions,
      polylineTilingOptions: params.polylineTilingOptions,
      circleTilingOptions: params.circleTilingOptions,
      minZoom: params.minZoom,
      maxZoom: params.maxZoom,
      restrictBounds: params.restrictBounds ?? undefined,
    };
    return provider.initialize(config).catch((error: unknown) => {
      if (!AzureMapsProvider.isDestroyedBeforeReady(error)) {
        this.showError(container, error instanceof Error ? error.message : String(error));
      }
      throw error;
    }) as Promise<Controller>;
  }

  protected override destroyMap(): void {
    // Design changes are applied live (the state's setter -> controller.setMapDesignType):
    // the map is only torn down when the element leaves the page.
    this.provider?.destroy();
    this.provider = null;
    for (const node of this.alerts.splice(0)) node.remove();
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return AzureMapsProvider.isDestroyedBeforeReady(error);
  }

  /** vue-for-azuremaps's alert: the reason the map is not there, in its place. */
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
