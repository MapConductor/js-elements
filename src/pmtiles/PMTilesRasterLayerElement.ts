import {
  LocalTileServer,
  TileScheme,
  TileServerRegistry,
  createRasterLayerState,
  type RasterLayerState,
} from '@mapconductor/js-sdk-core';
import { OpenedPMTilesArchive } from '@mapconductor/js-pmtiles';
import { MapLayerElement, type MapViewElement, type MapViewScope } from '@mapconductor/js-elements';

/** What `<PMTilesRasterLayer>` writes: react-pmtiles / vue-pmtiles' props, as initial values. */
export interface PMTilesRasterLayerParams {
  /** Where the archive is: an `http(s)://` URL, or a path on this site. */
  url: string;
  /** Sent with every request for the archive, for auth tokens. */
  headers?: Record<string, string>;
  /** The tiles' width in pixels; left out, it is read from a tile. */
  tileSize?: number;
  opacity?: number;
  visible?: boolean;
  zIndex?: number;
  /** The credit to show; left out, the archive's own `attribution` metadata. */
  attribution?: string;
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * `<mc-pmtiles-raster-layer>`: vue-pmtiles' / react-pmtiles' `PMTilesRasterLayer`.
 * A raster PMTiles archive (PNG / JPEG / WebP / AVIF tiles) read a range at a
 * time and served to the map through the local tile server as a RasterLayer.
 *
 * `url` / `headers` / `tileSize` / `attribution` reopen the archive;
 * `opacity` / `visible` / `zIndex` are pushed onto the layer state.
 * `onError` is told when the archive cannot be opened.
 */
export class PMTilesRasterLayerElement extends MapLayerElement<PMTilesRasterLayerParams> {
  /** Told when the archive cannot be opened. */
  onError: ((error: unknown) => void) | null = null;

  private overrides: Partial<PMTilesRasterLayerParams> = {};
  private generation = 0;
  private registered: string | null = null;
  private rasterState: RasterLayerState | null = null;
  private openedArchive: OpenedPMTilesArchive | null = null;

  private value<K extends keyof PMTilesRasterLayerParams>(key: K): PMTilesRasterLayerParams[K] {
    return key in this.overrides ? (this.overrides[key] as PMTilesRasterLayerParams[K]) : this.params[key];
  }

  get url(): string { return this.value('url'); }
  set url(next: string) { this.reopenWith({ url: next }); }
  get headers(): Record<string, string> | undefined { return this.value('headers'); }
  set headers(next: Record<string, string> | undefined) {
    if (JSON.stringify(next ?? {}) === JSON.stringify(this.headers ?? {})) return;
    this.reopenWith({ headers: next });
  }
  get tileSize(): number | undefined { return this.value('tileSize'); }
  set tileSize(next: number | undefined) { this.reopenWith({ tileSize: next }); }
  get attribution(): string | undefined { return this.value('attribution'); }
  set attribution(next: string | undefined) { this.reopenWith({ attribution: next }); }
  get opacity(): number { return this.value('opacity') ?? 1; }
  set opacity(next: number) { this.overrides.opacity = next; this.pushAppearance(); }
  get visible(): boolean { return this.value('visible') ?? true; }
  set visible(next: boolean) { this.overrides.visible = next; this.pushAppearance(); }
  get zIndex(): number { return this.value('zIndex') ?? 0; }
  set zIndex(next: number) { this.overrides.zIndex = next; this.pushAppearance(); }

  /** The layer on the map, once the archive is open. */
  get state(): RasterLayerState | null { return this.rasterState; }
  /** The opened archive (its header, tile size and credit), once open. */
  get archive(): OpenedPMTilesArchive | null { return this.openedArchive; }

  protected attach(scope: MapViewScope, _map: MapViewElement): void {
    this.open(scope);
  }

  protected detach(scope: MapViewScope, _map: MapViewElement): void {
    this.close(scope);
  }

  private reopenWith(change: Partial<PMTilesRasterLayerParams>): void {
    Object.assign(this.overrides, change);
    const scope = this.scope;
    if (!scope) return;
    this.close(scope);
    this.open(scope);
  }

  private open(scope: MapViewScope): void {
    const generation = ++this.generation;
    const tileServer = TileServerRegistry.get();
    void (async () => {
      const next = await OpenedPMTilesArchive.open(this.url, { ...(this.headers ?? {}) }, this.tileSize, this.attribution);
      if (generation !== this.generation) return;
      // `/__tiles/` URLs only resolve while the tile service worker controls the page.
      if (LocalTileServer.isServiceWorkerSupported()) {
        tileServer.startServiceWorker('/tile-sw.js');
        await tileServer.waitForController();
        if (generation !== this.generation) return;
      }
      tileServer.register(next.routeId, next.provider);
      this.registered = next.routeId;
      this.openedArchive = next;
      const { header } = next.provider;
      this.rasterState = createRasterLayerState({
        id: next.routeId,
        source: {
          type: 'UrlTemplate',
          template: tileServer.urlTemplate({ routeId: next.routeId, tileSize: next.tileSize }),
          tileSize: next.tileSize,
          minZoom: header.minZoom,
          maxZoom: header.maxZoom,
          attributionRules: next.attribution ? [{ attribution: next.attribution }] : [],
          scheme: TileScheme.XYZ,
        },
        opacity: clamp(this.opacity),
        visible: this.visible,
        zIndex: this.zIndex,
      });
      scope.rasterLayerCollector.add(this.rasterState);
    })().catch((error: unknown) => {
      if (generation === this.generation) this.onError?.(error);
    });
  }

  private close(scope: MapViewScope): void {
    this.generation++;
    if (this.rasterState) scope.rasterLayerCollector.remove(this.rasterState.id);
    this.rasterState = null;
    this.openedArchive = null;
    if (this.registered) TileServerRegistry.get().unregister(this.registered);
    this.registered = null;
  }

  private pushAppearance(): void {
    const state = this.rasterState;
    if (!state) return;
    state.opacity = clamp(this.opacity);
    state.visible = this.visible;
    state.zIndex = this.zIndex;
  }
}
