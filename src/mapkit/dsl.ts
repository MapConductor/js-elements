/**
 * `@mapconductor/js-elements/mapkit/dsl`: the map views of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * js-for-mapkit has no `./state` entry, so the designs are listed here:
 * js-for-mapkit's MapKitMapDesign constants.
 * Loaded by Node as it is (no relative imports): the encoding is design.ts's codec.
 */
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** Constant name -> id. */
const DESIGN_IDS: Record<string, string> = {
  Standard: 'standard',
  Satellite: 'satellite',
  Hybrid: 'hybrid',
  SatelliteFlyover: 'satelliteFlyover',
  HybridFlyover: 'hybridFlyover',
  MutedStandard: 'mutedStandard',
};

/** `MapKitMapDesign.Standard` etc., as the map element's params carry them (the `MapKitMapDesign` codec). */
const designs: Record<string, unknown> = {};
for (const [name, id] of Object.entries(DESIGN_IDS)) {
  designs[name] = { $mc: 'MapKitMapDesign', v: { id, attributionRules: [] } };
}

const client = '@mapconductor/js-elements/mapkit';
/** The token is not written in the Markdown: the build reads it from the site's environment. */
const envParams = { token: 'PUBLIC_MAPKIT_TOKEN' };

export const mapKitMapViews: MapViewDefinition[] = [
  { name: 'MapKitMapView', tag: 'mc-mapkit-map-view', client, designs: { namespace: 'MapKitMapDesign', values: designs }, envParams },
];

export default { mapViews: mapKitMapViews } satisfies DslModule;
