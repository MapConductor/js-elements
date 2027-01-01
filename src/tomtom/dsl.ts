/**
 * `@mapconductor/js-elements/tomtom/dsl`: the map views of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * Imports js-for-tomtom's `./state` entry only (js-sdk-core at run time; the
 * TomTom SDK is a type there): no map SDK at build time.
 * Loaded by Node as it is (no relative imports): the encoding is design.ts's codec.
 */
import { TomTomDesign } from '@mapconductor/js-for-tomtom/state';
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** `TomTomDesign.Standard` etc., as the map element's params carry them (the `TomTomDesign` codec). */
const designs: Record<string, unknown> = {};
for (const [name, value] of Object.entries(TomTomDesign)) {
  if (value instanceof TomTomDesign) {
    designs[name] = { $mc: 'TomTomDesign', v: { id: value.id, style: value.style, attributionRules: value.attributionRules } };
  }
}

const client = '@mapconductor/js-elements/tomtom';
/** The API key is not written in the Markdown: the build reads it from the site's environment. */
const envParams = { apiKey: 'PUBLIC_TOMTOM_API_KEY' };

export const tomTomMapViews: MapViewDefinition[] = [
  { name: 'TomTomMapView', tag: 'mc-tomtom-map-view', client, designs: { namespace: 'TomTomMapDesign', values: designs }, envParams },
  { name: 'TomTomMapView2D', tag: 'mc-tomtom-map-view-2d', client, designs: { namespace: 'TomTomMapDesign', values: designs }, envParams },
];

export default { mapViews: tomTomMapViews } satisfies DslModule;
