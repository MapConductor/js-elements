/**
 * MapboxDesign across the server/browser boundary, so a page writes
 * `mapDesignType={MapboxDesign.Streets}` as on Android / React / Vue.
 * Imports js-for-mapbox's `./state` entry only: no mapbox-gl on the server.
 */
import { MapboxDesign } from '@mapconductor/js-for-mapbox/state';
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

const builtIn = new Map<string, MapboxDesign>();
for (const value of Object.values(MapboxDesign)) {
  if (value instanceof MapboxDesign) builtIn.set(value.id, value);
}

registerCodec<MapboxDesign>({
  name: 'MapboxDesign',
  test: (v): v is MapboxDesign => v instanceof MapboxDesign,
  encode: (d) => ({ id: d.id, styleJsonURL: d.styleJsonURL, attributionRules: d.attributionRules }),
  decode: (v) => {
    const { id, styleJsonURL, attributionRules } = v as {
      id: string; styleJsonURL: string | object; attributionRules?: AttributionRule[];
    };
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (known && JSON.stringify(known.styleJsonURL) === JSON.stringify(styleJsonURL)) return known;
    return new MapboxDesign(id, styleJsonURL, attributionRules ?? []);
  },
});

export { MapboxDesign };
