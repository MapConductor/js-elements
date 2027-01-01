/**
 * MapTilerDesign across the server/browser boundary, so a page writes
 * `mapDesignType={MapTilerDesign.Streets}` as on Android / React / Vue.
 * Imports js-for-maptiler's `./state` entry only: no maplibre-gl on the server.
 */
import { MapTilerDesign } from '@mapconductor/js-for-maptiler/state';
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

const builtIn = new Map<string, MapTilerDesign>();
for (const value of Object.values(MapTilerDesign)) {
  if (value instanceof MapTilerDesign) builtIn.set(value.id, value);
}

/** What the codec carries: the constructor's arguments. */
export interface EncodedMapTilerDesign {
  id: string;
  styleId: string;
  attributionRules?: readonly AttributionRule[];
  /** A style of its own (a vector style shown as the design), instead of a MapTiler Cloud map. */
  style?: string | object;
}

registerCodec<MapTilerDesign>({
  name: 'MapTilerDesign',
  test: (v): v is MapTilerDesign => v instanceof MapTilerDesign,
  encode: (d): EncodedMapTilerDesign => ({ id: d.id, styleId: d.styleId, attributionRules: d.attributionRules, style: d.style }),
  decode: (v) => {
    const { id, styleId, attributionRules, style } = v as EncodedMapTilerDesign;
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (known && known.styleId === styleId && JSON.stringify(known.style) === JSON.stringify(style)) return known;
    return new MapTilerDesign(id, styleId, attributionRules ?? [], style);
  },
});

export { MapTilerDesign };
