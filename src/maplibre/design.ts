/**
 * MapLibreDesign across the server/browser boundary, so a page writes
 * `mapDesignType={MapLibreDesign.OsmBrightJa}` as on Android / React / Vue.
 * Imports js-for-maplibre's `./state` entry only: no maplibre-gl on the server.
 */
import { MapLibreDesign } from '@mapconductor/js-for-maplibre/state';
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

const builtIn = new Map<string, MapLibreDesign>();
for (const value of Object.values(MapLibreDesign)) {
  if (value instanceof MapLibreDesign) builtIn.set(value.id, value);
}

registerCodec<MapLibreDesign>({
  name: 'MapLibreDesign',
  test: (v): v is MapLibreDesign => v instanceof MapLibreDesign,
  encode: (d) => ({ id: d.id, styleJsonURL: d.styleJsonURL, attributionRules: d.attributionRules }),
  decode: (v) => {
    const { id, styleJsonURL, attributionRules } = v as {
      id: string; styleJsonURL: string | object; attributionRules?: AttributionRule[];
    };
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (known && JSON.stringify(known.styleJsonURL) === JSON.stringify(styleJsonURL)) return known;
    return new MapLibreDesign(id, styleJsonURL, attributionRules ?? []);
  },
});

export { MapLibreDesign };
