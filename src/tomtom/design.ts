/**
 * TomTomDesign across the server/browser boundary, so a page writes
 * `mapDesignType={TomTomDesign.StandardDark}` as on Android / React / Vue.
 * Imports js-for-tomtom's `./state` entry only: no TomTom SDK or maplibre-gl on the server.
 */
import { TomTomDesign } from '@mapconductor/js-for-tomtom/state';
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

const builtIn = new Map<string, TomTomDesign>();
for (const value of Object.values(TomTomDesign)) {
  if (value instanceof TomTomDesign) builtIn.set(value.id, value);
}

/** What the codec carries: the Orbis style (an id or a StandardStyle config) is plain data. */
export interface EncodedTomTomDesign {
  id: string;
  style: TomTomDesign['style'];
  attributionRules: readonly AttributionRule[];
}

registerCodec<TomTomDesign>({
  name: 'TomTomDesign',
  test: (v): v is TomTomDesign => v instanceof TomTomDesign,
  encode: (d): EncodedTomTomDesign => ({ id: d.id, style: d.style, attributionRules: d.attributionRules }),
  decode: (v) => {
    const { id, style, attributionRules } = v as EncodedTomTomDesign;
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (
      known &&
      JSON.stringify(known.style) === JSON.stringify(style) &&
      JSON.stringify(known.attributionRules) === JSON.stringify(attributionRules ?? [])
    ) {
      return known;
    }
    return new TomTomDesign(id, style, attributionRules ?? []);
  },
});

export { TomTomDesign };
