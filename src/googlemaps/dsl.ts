/**
 * `@mapconductor/js-elements/googlemaps/dsl`: the map views of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * Imports js-for-googlemaps's `./state` entry only: no Maps JS API at build time.
 * Loaded by Node as it is (no relative imports): the encoding is design.ts's codec.
 */
import { GoogleMapDesign } from '@mapconductor/js-for-googlemaps/state';
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** `GoogleMapDesign.Satellite` etc., as the map element's params carry them (the `GoogleMapDesign` codec). */
const designs: Record<string, unknown> = {};
for (const [name, value] of Object.entries(GoogleMapDesign)) {
  // The namespace also holds Create (a function): only the design objects.
  if (typeof value === 'object' && value !== null) {
    designs[name] = { $mc: 'GoogleMapDesign', v: { id: value.id, attributionRules: value.attributionRules ?? [] } };
  }
}

const client = '@mapconductor/js-elements/googlemaps';
/** The API key is not written in the Markdown: the build reads it from the site's environment. */
const envParams = { apiKey: 'PUBLIC_GOOGLE_MAPS_API_KEY' };

export const googleMapViews: MapViewDefinition[] = [
  { name: 'GoogleMapView', tag: 'mc-google-map-view', client, designs: { namespace: 'GoogleMapDesign', values: designs }, envParams },
  { name: 'GoogleMapView2D', tag: 'mc-google-map-view-2d', client, designs: { namespace: 'GoogleMapDesign', values: designs }, envParams },
];

export default { mapViews: googleMapViews } satisfies DslModule;
