/**
 * HereMapDesign across the server/browser boundary, so a page writes
 * `mapDesignType={HereMapDesign.NormalNight}` as on Android / React / Vue.
 * Imports js-for-here's `./state` entry only: nothing of the HERE API on the server.
 */
import { HereMapDesign } from '@mapconductor/js-for-here/state';
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

const builtIn = new Map<string, HereMapDesign>();
for (const value of Object.values(HereMapDesign)) {
  if (value instanceof HereMapDesign) builtIn.set(value.id, value);
}

/** What the codec carries: the id is the HERE style, so it rebuilds the design. */
export interface EncodedHereMapDesign {
  id: string;
  attributionRules: readonly AttributionRule[];
}

registerCodec<HereMapDesign>({
  name: 'HereMapDesign',
  test: (v): v is HereMapDesign => v instanceof HereMapDesign,
  encode: (d): EncodedHereMapDesign => ({ id: d.id, attributionRules: d.attributionRules }),
  decode: (v) => {
    const { id, attributionRules } = v as EncodedHereMapDesign;
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (known && JSON.stringify(known.attributionRules) === JSON.stringify(attributionRules ?? [])) return known;
    return new HereMapDesign(id, attributionRules ?? []);
  },
});

export { HereMapDesign };
