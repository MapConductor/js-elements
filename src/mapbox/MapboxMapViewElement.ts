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
} from '@mapconductor/js-sdk-core';
import {
  MapboxDesign,
  MapboxProvider,
  MapboxViewState,
  type MapboxConfig,
  type MapboxMapDesignType,
  type MapboxViewController,
  type MapboxViewStateInterface,
} from '@mapconductor/js-for-mapbox';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import type { StyleSpecification } from 'mapbox-gl';
import './design';

/** What `<MapboxMapView>` sends: react-for-mapbox's MapBoxMapViewProps, minus callbacks and state. */
export interface MapboxMapViewParams extends MapViewParams {
  accessToken?: string;
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: MapboxMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  projection?: MapProjection;
}

type Controller = MapboxViewController & MapViewHostController;

const MISSING_ACCESS_TOKEN_MESSAGE =
  'This Mapbox style needs an access token. Pass accessToken to <MapboxMapView>, ' +
  'or set PUBLIC_MAPBOX_ACCESS_TOKEN in the site\'s environment, or choose a non-Mapbox style.';

/**
 * What Mapbox GL JS will accept of a MapLibre style. Same as the function of
 * the same name in react-for-mapbox's / vue-for-mapbox's view.
 *
 * The layer properties are shared, but two root keys are not: MapLibre's
 * `projection` is `{ type }` where Mapbox's is `{ name }` -- and Mapbox's
 * validator crashes on the former rather than reporting it -- and MapLibre's
 * root `sky` is a colour ramp Mapbox has no equivalent for (its sky is a
 * layer). The projection is carried over where the name is shared; the sky
 * is dropped; of several sprite sheets the default one is kept. A URL is
 * passed through untouched: what it points at is the server's business.
 */
function toMapboxStyle(style: string | object): string | object {
  if (typeof style === 'string') return style;
  const { projection, sky, sprite, ...rest } = style as {
    projection?: { type?: string; name?: string };
    sky?: unknown;
    sprite?: string | { id?: string; url: string }[];
  };
  const result: Record<string, unknown> = { ...rest };
  const name = projection?.name ?? projection?.type;
  if (name === 'globe' || name === 'mercator') result['projection'] = { name };
  // MapLibre allows several sprite sheets; Mapbox takes one. The default
  // sheet is the one unprefixed icon names resolve to.
  if (Array.isArray(sprite)) {
    const chosen = sprite.find((entry) => entry.id === 'default') ?? sprite[0];
    if (chosen) result['sprite'] = chosen.url;
  } else if (sprite !== undefined) {
    result['sprite'] = sprite;
  }
  void sky;
  return result;
}

/** A `mapbox://` style (or one that loads `mapbox://` sources) is refused without a token. */
function needsAccessToken(style: string | object): boolean {
  return (typeof style === 'string' ? style : JSON.stringify(style)).includes('mapbox://');
}

/**
 * `<mc-mapbox-map-view>`: react-for-mapbox's `InternalMapBoxMapView` /
 * vue-for-mapbox's view. The provider-independent steps are in
 * MapViewElement; this adds what the Mapbox view adds, in the same order,
 * and the access token check of the React example's MapboxSingletonView.
 */
export class MapboxMapViewElement extends MapViewElement<MapboxViewStateInterface, Controller, MapboxMapViewParams> {
  private provider: MapboxProvider | null = null;
  private errorNode: HTMLElement | null = null;
  /** Set by the element name: `mc-mapbox-map-view-2d` defaults to Mercator, as MapBoxMapView2D does. */
  protected defaultProjection: MapProjection = MapProjection.Globe;

  /** Changes the projection at run time (the `projection` prop in React / Vue). */
  set projection(value: MapProjection | undefined) { this.updateParams({ projection: value }); }

  protected override createState(params: MapboxMapViewParams): MapboxViewStateInterface {
    return new MapboxViewState({
      id: params.stateId,
      accessToken: params.accessToken,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override registerEarlyServices(state: MapboxViewStateInterface): () => void {
    // Mapbox draws vector styles natively: registered before the map is ready,
    // so a layer reading the registry on the ready update finds it.
    state.serviceRegistry.put(
      VectorStyleSupportKey,
      new VectorStyleAsDesign(state, (style, key, rules) => new MapboxDesign(key, toMapboxStyle(style), rules)),
    );
    return () => state.serviceRegistry.remove(VectorStyleSupportKey);
  }

  protected override initializeMap(container: HTMLElement, state: MapboxViewStateInterface, params: MapboxMapViewParams): Promise<Controller> {
    const accessToken = state.accessToken?.trim() || undefined;
    if (!accessToken && needsAccessToken(state.mapDesignType.styleJsonURL)) {
      this.showError(container, MISSING_ACCESS_TOKEN_MESSAGE);
      return Promise.reject(new Error(MISSING_ACCESS_TOKEN_MESSAGE));
    }
    const provider = new MapboxProvider();
    this.provider = provider;
    // `None` is handed over as the style object: mapbox-gl rejects a `data:`
    // style URL (it goes through its own request path, not fetch).
    const style =
      state.mapDesignType.id === MapboxDesign.None.id
        ? (BLANK_MAP_STYLE as StyleSpecification)
        : (state.mapDesignType.styleJsonURL as string | StyleSpecification);
    const config: MapboxConfig = {
      container,
      style,
      accessToken,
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
    return MapboxProvider.isDestroyedBeforeLoad(error);
  }

  protected override applyParams(controller: Controller): void {
    super.applyParams(controller);
    controller.setProjection(this.params.projection ?? this.defaultProjection);
  }

  /** useVectorStyleMutationSupport: this renderer can change a loaded style in place. */
  protected override onControllerReady(controller: Controller, state: MapboxViewStateInterface): () => void {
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

export class MapboxMapView2DElement extends MapboxMapViewElement {
  protected override defaultProjection: MapProjection = MapProjection.Mercator;
}
