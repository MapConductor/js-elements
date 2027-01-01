/**
 * `@mapconductor/js-elements/here/dsl`: the map view of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * Imports js-for-here's `./state` entry only (js-sdk-core and nothing else).
 * Loaded by Node as it is (no relative imports): the encoding is design.ts's codec.
 */
import { HereMapDesign } from '@mapconductor/js-for-here/state';
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** `HereMapDesign.NormalDay` etc., as the map element's params carry them (the `HereMapDesign` codec). */
const designs: Record<string, unknown> = {};
for (const [name, value] of Object.entries(HereMapDesign)) {
  if (value instanceof HereMapDesign) {
    designs[name] = { $mc: 'HereMapDesign', v: { id: value.id, attributionRules: value.attributionRules } };
  }
}

const client = '@mapconductor/js-elements/here';
/** The API key is not written in the Markdown: the build reads it from the site's environment. */
const envParams = { apiKey: 'PUBLIC_HERE_API_KEY' };

export const hereMapViews: MapViewDefinition[] = [
  { name: 'HereMapView', tag: 'mc-here-map-view', client, designs: { namespace: 'HereMapDesign', values: designs }, envParams },
];

export default { mapViews: hereMapViews } satisfies DslModule;
