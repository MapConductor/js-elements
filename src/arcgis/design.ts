/**
 * ArcGISDesign across the server/browser boundary, so a page writes
 * `mapDesignType={ArcGISDesign.Streets}` as on Android / React / Vue.
 * Imports js-for-arcgis's `./state` entry only: no @arcgis/core on the server.
 */
import { ArcGISDesign } from '@mapconductor/js-for-arcgis/state';
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

const builtIn = new Map<string, ArcGISDesign>();
for (const value of Object.values(ArcGISDesign)) {
  if (value instanceof ArcGISDesign) builtIn.set(value.id, value);
}

/** What the codec carries: enough to rebuild the design in the browser. */
export interface EncodedArcGISDesign {
  id: string;
  elevationSources: readonly string[];
  attributionRules: readonly AttributionRule[];
}

export const encodeArcGISDesign = (d: ArcGISDesign): EncodedArcGISDesign => ({
  id: d.id,
  elevationSources: d.elevationSources,
  attributionRules: d.attributionRules,
});

registerCodec<ArcGISDesign>({
  name: 'ArcGISDesign',
  test: (v): v is ArcGISDesign => v instanceof ArcGISDesign,
  encode: encodeArcGISDesign,
  decode: (v) => {
    const { id, elevationSources, attributionRules } = v as EncodedArcGISDesign;
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    const known = builtIn.get(id);
    if (
      known &&
      JSON.stringify(known.elevationSources) === JSON.stringify(elevationSources ?? []) &&
      JSON.stringify(known.attributionRules) === JSON.stringify(attributionRules ?? [])
    ) {
      return known;
    }
    return new ArcGISDesign(id, elevationSources ?? [], attributionRules ?? []);
  },
});

export { ArcGISDesign };
