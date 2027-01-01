import {
  LocalTileServer,
  TileScheme,
  TileServerRegistry,
  createRasterLayerState,
  type RasterLayerState,
} from '@mapconductor/js-sdk-core';
import { OpenedGeoPackage } from '@mapconductor/js-geopackage';
import { MapLayerElement, type MapViewElement, type MapViewScope } from '@mapconductor/js-elements';

/** What `<GeoPackageRasterLayer>` writes: react-geopackage's props, as initial values. */
export interface GeoPackageRasterLayerParams {
  /** Where the GeoPackage is: an `http(s)://` URL, or a path on this site. */
  url: string;
  /** The tile table to show; left out, the first one in `gpkg_contents`. */
  table?: string;
  /** Sent with every request for the file, for auth tokens. */
  headers?: Record<string, string>;
  /** The tiles' width in pixels; left out, the table's own `tile_width`. */
  tileSize?: number;
  opacity?: number;
  visible?: boolean;
  zIndex?: number;
  /** The credit to show; a GeoPackage carries none of its own. */
  attribution?: string;
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * `<mc-geopackage-raster-layer>`: react-geopackage's `GeoPackageRasterLayer`.
 * A tile table of a GeoPackage (PNG / JPEG / WebP tiles in Web Mercator), the
 * SQLite file read a page at a time with HTTP Range requests, served to the map
 * through the local tile server as a RasterLayer. The feature tables are drawn
 * by VectorTileLayer with a `geopackage://` source.
 *
 * `url` / `table` / `headers` / `tileSize` / `attribution` reopen the file;
 * `opacity` / `visible` / `zIndex` are pushed onto the layer state.
 * `onError` is told when the file cannot be opened or its table cannot be shown
 * (vector tiles, another projection).
 */
export class GeoPackageRasterLayerElement extends MapLayerElement<GeoPackageRasterLayerParams> {
  /** Told when the file cannot be opened or its table cannot be shown. */
  onError: ((error: unknown) => void) | null = null;

  private overrides: Partial<GeoPackageRasterLayerParams> = {};
  private generation = 0;
  private registered: string | null = null;
  private rasterState: RasterLayerState | null = null;
  private openedFile: OpenedGeoPackage | null = null;

  private value<K extends keyof GeoPackageRasterLayerParams>(key: K): GeoPackageRasterLayerParams[K] {
    return key in this.overrides ? (this.overrides[key] as GeoPackageRasterLayerParams[K]) : this.params[key];
  }

  get url(): string { return this.value('url'); }
  set url(next: string) { this.reopenWith({ url: next }); }
  get table(): string | undefined { return this.value('table'); }
  set table(next: string | undefined) { this.reopenWith({ table: next }); }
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

  /** The layer on the map, once the file is open. */
  get state(): RasterLayerState | null { return this.rasterState; }
  /** The opened tile table (its tile size, zooms and credit), once open. */
  get geoPackage(): OpenedGeoPackage | null { return this.openedFile; }

  protected attach(scope: MapViewScope, _map: MapViewElement): void {
    this.open(scope);
  }

  protected detach(scope: MapViewScope, _map: MapViewElement): void {
    this.close(scope);
  }

  private reopenWith(change: Partial<GeoPackageRasterLayerParams>): void {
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
      const next = await OpenedGeoPackage.open(this.url, { ...(this.headers ?? {}) }, this.table, this.tileSize, this.attribution);
      if (generation !== this.generation) return;
      // `/__tiles/` URLs only resolve while the tile service worker controls the page.
      if (LocalTileServer.isServiceWorkerSupported()) {
        tileServer.startServiceWorker('/tile-sw.js');
        await tileServer.waitForController();
        if (generation !== this.generation) return;
      }
      tileServer.register(next.routeId, next.provider);
      this.registered = next.routeId;
      this.openedFile = next;
      this.rasterState = createRasterLayerState({
        id: next.routeId,
        source: {
          type: 'UrlTemplate',
          template: tileServer.urlTemplate({ routeId: next.routeId, tileSize: next.tileSize }),
          tileSize: next.tileSize,
          minZoom: next.minZoom,
          maxZoom: next.maxZoom,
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
    this.openedFile = null;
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
