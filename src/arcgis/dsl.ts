/**
 * `@mapconductor/js-elements/arcgis/dsl`: the map views of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * Imports js-for-arcgis's `./state` entry only: no @arcgis/core at build time.
 * Loaded by Node as it is (no relative imports): the encoding is design.ts's codec.
 */
import { ArcGISDesign } from '@mapconductor/js-for-arcgis/state';
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** `ArcGISDesign.Streets` etc., as the map element's params carry them (the `ArcGISDesign` codec). */
const designs: Record<string, unknown> = {};
for (const [name, value] of Object.entries(ArcGISDesign)) {
  if (value instanceof ArcGISDesign) {
    designs[name] = {
      $mc: 'ArcGISDesign',
      v: { id: value.id, elevationSources: value.elevationSources, attributionRules: value.attributionRules },
    };
  }
}

const client = '@mapconductor/js-elements/arcgis';
/** The API key is not written in the Markdown: the build reads it from the site's environment. */
const envParams = { apiKey: 'PUBLIC_ARCGIS_API_KEY' };

export const arcGISMapViews: MapViewDefinition[] = [
  { name: 'ArcGISMapView', tag: 'mc-arcgis-map-view', client, designs: { namespace: 'ArcGISDesign', values: designs }, envParams },
  { name: 'ArcGISMapView2D', tag: 'mc-arcgis-map-view-2d', client, designs: { namespace: 'ArcGISDesign', values: designs }, envParams },
];

export default { mapViews: arcGISMapViews } satisfies DslModule;
