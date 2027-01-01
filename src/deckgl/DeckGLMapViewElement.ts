import {
  createMapCameraPosition,
  type GeoRectBounds,
  type MapCameraPositionInterface,
  type MarkerTilingOptions,
} from '@mapconductor/js-sdk-core';
import {
  DeckGLMapViewState,
  DeckGLProvider,
  type DeckGLConfig,
  type DeckGLMapDesignType,
  type DeckGLMapViewController,
  type DeckGLMapViewStateInterface,
} from '@mapconductor/js-for-deckgl';
import { MapViewElement, type MapViewHostController, type MapViewParams } from '@mapconductor/js-elements';
import './design';

/** What `<DeckGLMapView>` sends: react-for-deckgl's props, minus callbacks and state. */
export interface DeckGLMapViewParams extends MapViewParams {
  cameraPosition?: MapCameraPositionInterface;
  mapDesignType?: DeckGLMapDesignType;
  stateId?: string;
  restrictBounds?: GeoRectBounds | null;
  markerTilingOptions?: MarkerTilingOptions;
  options?: DeckGLConfig['options'];
}

type Controller = DeckGLMapViewController & MapViewHostController;

/** Raised in place of the error of an initialize() whose map was destroyed meanwhile. */
const DESTROYED_BEFORE_LOAD = new Error('DeckGLMapView destroyed before load');

/** MapViewElement's lifecycle, private there: called to create the map again. */
type Lifecycle = { mounted: boolean; mount(): void; unmount(): void };

/**
 * `<mc-deckgl-map-view>`: react-for-deckgl's / vue-for-deckgl's
 * `DeckGLMapView`. The provider-independent steps are in MapViewElement.
 *
 * deck.gl draws the basemap itself (a tile layer chosen at creation) and its
 * controller cannot change it, so, as the React view's effect dependencies
 * say, the map is created again when the design id, `minZoom` or `maxZoom`
 * changes (`markerTilingOptions` and `options` cannot change here: they are
 * the server's). The state and the overlays stay; the new map takes them.
 */
export class DeckGLMapViewElement extends MapViewElement<DeckGLMapViewStateInterface, Controller, DeckGLMapViewParams> {
  private disposeProvider: (() => void) | null = null;
  /** What the current map was created with (the views' effect dependencies). */
  private createdWith: { designId: string; minZoom: number | undefined; maxZoom: number | undefined } | null = null;
  private recreateQueued = false;

  protected override createState(params: DeckGLMapViewParams): DeckGLMapViewStateInterface {
    return new DeckGLMapViewState({
      id: params.stateId,
      mapDesignType: params.mapDesignType,
      cameraPosition: params.cameraPosition ? createMapCameraPosition(params.cameraPosition) : undefined,
    });
  }

  protected override initializeMap(container: HTMLElement, state: DeckGLMapViewStateInterface, params: DeckGLMapViewParams): Promise<Controller> {
    // deck.gl draws into the container (and paints the design's background colour on it).
    container.style.overflow = 'hidden';
    this.createdWith = { designId: state.mapDesignType.id, minZoom: params.minZoom, maxZoom: params.maxZoom };
    const provider = new DeckGLProvider();
    let alive = true;
    this.disposeProvider = () => { alive = false; provider.destroy(); };
    const config: DeckGLConfig = {
      container,
      initCameraPosition: state.cameraPosition,
      mapDesignType: state.mapDesignType,
      maxZoom: params.maxZoom,
      minZoom: params.minZoom,
      restrictBounds: params.restrictBounds ?? undefined,
      markerTilingOptions: params.markerTilingOptions,
      polylineTilingOptions: params.polylineTilingOptions,
      circleTilingOptions: params.circleTilingOptions,
      options: params.options,
    };
    return provider.initialize(config).then(
      (ctrl) => ctrl as Controller,
      (error: unknown) => { throw alive ? error : DESTROYED_BEFORE_LOAD; },
    );
  }

  protected override destroyMap(): void {
    this.disposeProvider?.();
    this.disposeProvider = null;
    this.createdWith = null;
  }

  protected override isDestroyedBeforeLoad(error: unknown): boolean {
    return error === DESTROYED_BEFORE_LOAD;
  }

  /** A design set while the map was loading is not on it: MapViewElement hands it to a setMapDesignType deck.gl lacks. */
  protected override onControllerReady(): () => void {
    this.recreateIfChanged();
    return () => {};
  }

  /** Called on every design change (and camera change): a new design id means a new map. */
  protected override queueLayout(): void {
    super.queueLayout();
    this.recreateIfChanged();
  }

  protected override applyParams(controller: Controller): void {
    super.applyParams(controller);
    this.recreateIfChanged();
  }

  private recreateIfChanged(): void {
    const created = this.createdWith;
    if (!created || !this.controller || this.recreateQueued) return;
    if (
      created.designId === this.state.mapDesignType.id &&
      created.minZoom === this.params.minZoom &&
      created.maxZoom === this.params.maxZoom
    ) {
      return;
    }
    // Out of the listener that noticed it: tearing down clears that listener.
    this.recreateQueued = true;
    queueMicrotask(() => {
      this.recreateQueued = false;
      const lifecycle = this as unknown as Lifecycle;
      if (!lifecycle.mounted || !this.isConnected) return;
      lifecycle.unmount();
      lifecycle.mount();
    });
  }
}
