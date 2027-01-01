/**
 * LongdoDesign across the server/browser boundary, so a page writes
 * `mapDesignType={LongdoDesign.Dark}` as on Android / React / Vue.
 * Imports js-for-longdo's `./state` entry only: no Longdo script on the server.
 */
import { LongdoDesign } from '@mapconductor/js-for-longdo/state';
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

const builtIn = new Map<string, LongdoDesign>();
for (const value of Object.values(LongdoDesign)) {
  if (value instanceof LongdoDesign) builtIn.set(value.id, value);
}

/** What the codec carries: enough to rebuild the design in the browser. */
export interface EncodedLongdoDesign {
  id: string;
  layerName: string;
  attributionRules: readonly AttributionRule[];
}

registerCodec<LongdoDesign>({
  name: 'LongdoDesign',
  test: (v): v is LongdoDesign => v instanceof LongdoDesign,
  encode: (d): EncodedLongdoDesign => ({ id: d.id, layerName: d.layerName, attributionRules: d.attributionRules }),
  decode: (v) => {
    const { id, layerName, attributionRules } = v as EncodedLongdoDesign;
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (
      known &&
      known.layerName === layerName &&
      JSON.stringify(known.attributionRules) === JSON.stringify(attributionRules ?? [])
    ) {
      return known;
    }
    return new LongdoDesign(id, layerName, attributionRules ?? []);
  },
});

export { LongdoDesign };
