/**
 * LeafletDesign across the server/browser boundary, so a page writes
 * `mapDesignType={LeafletDesign.OpenStreetMap}` as on Android / React / Vue.
 *
 * js-for-leaflet has no `./state` entry and its main entry imports Leaflet,
 * which touches `window` at import. So the server gets a data-only stand-in
 * with the same constructor and constants; the browser half of the codec (in
 * LeafletMapViewElement.ts) turns it into js-for-leaflet's LeafletDesign.
 */
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';
// Type-only (erased): the server never loads js-for-leaflet. Not from 'leaflet'
// directly: @types/leaflet is js-for-leaflet's dev dependency, not ours.
import type { LeafletMapDesignType } from '@mapconductor/js-for-leaflet';

type TileLayerOptions = LeafletMapDesignType['tileOptions'];

/** js-for-leaflet's `LeafletDesignParams`. */
export interface LeafletDesignParams {
  id: string;
  tileUrl: string | null;
  tileOptions?: TileLayerOptions;
  attributionRules?: readonly AttributionRule[];
}

/**
 * What the codec carries. A built-in design is its id alone (the browser takes
 * js-for-leaflet's constant); any other carries its params.
 */
export type EncodedLeafletDesign = { id: string; params?: LeafletDesignParams };

export const LEAFLET_DESIGN_CODEC = 'LeafletDesign';

/** js-for-leaflet's constants: sent by id. */
const builtIns = new WeakSet<object>();

/** js-for-leaflet's LeafletDesign, as data (no Leaflet). */
export class LeafletDesign {
  readonly id: string;
  readonly tileUrl: string | null;
  readonly tileOptions: TileLayerOptions;
  readonly attributionRules: readonly AttributionRule[];
  constructor({ id, tileUrl, tileOptions = {}, attributionRules = [] }: LeafletDesignParams) {
    this.id = id;
    this.tileUrl = tileUrl;
    this.tileOptions = tileOptions;
    this.attributionRules = attributionRules;
  }

  getValue(): string { return this.tileUrl ?? ''; }

  // The ids of js-for-leaflet's constants; the browser resolves them there.
  // (Constructed in the class body: the outer binding is not set until it ends.)
  static readonly OpenStreetMap: LeafletDesign = builtIn(
    new LeafletDesign({ id: 'openstreetmap', tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' }),
  );
  static readonly None: LeafletDesign = builtIn(new LeafletDesign({ id: 'none', tileUrl: null }));
}

function builtIn(design: LeafletDesign): LeafletDesign {
  builtIns.add(design);
  return design;
}

// The server half (no decode): the browser half registered by the element completes it.
registerCodec<LeafletDesign>({
  name: LEAFLET_DESIGN_CODEC,
  test: (v): v is LeafletDesign => v instanceof LeafletDesign,
  encode: (d): EncodedLeafletDesign =>
    builtIns.has(d)
      ? { id: d.id }
      : { id: d.id, params: { id: d.id, tileUrl: d.tileUrl, tileOptions: d.tileOptions, attributionRules: d.attributionRules } },
});
