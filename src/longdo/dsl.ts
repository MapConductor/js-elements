/**
 * `@mapconductor/js-elements/longdo/dsl`: the map views of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * Imports js-for-longdo's `./state` entry only (js-sdk-core and nothing else).
 * Loaded by Node as it is (no relative imports): the encoding is design.ts's codec.
 */
import { LongdoDesign } from '@mapconductor/js-for-longdo/state';
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** `LongdoDesign.Normal` etc., as the map element's params carry them (the `LongdoDesign` codec). */
const designs: Record<string, unknown> = {};
for (const [name, value] of Object.entries(LongdoDesign)) {
  if (value instanceof LongdoDesign) {
    designs[name] = {
      $mc: 'LongdoDesign',
      v: { id: value.id, layerName: value.layerName, attributionRules: value.attributionRules },
    };
  }
}

const client = '@mapconductor/js-elements/longdo';
/** The API key is not written in the Markdown: the build reads it from the site's environment. */
const envParams = { apiKey: 'PUBLIC_LONGDO_API_KEY' };

export const longdoMapViews: MapViewDefinition[] = [
  { name: 'LongdoMapView', tag: 'mc-longdo-map-view', client, designs: { namespace: 'LongdoDesign', values: designs }, envParams },
  { name: 'LongdoMapView2D', tag: 'mc-longdo-map-view-2d', client, designs: { namespace: 'LongdoDesign', values: designs }, envParams },
];

export default { mapViews: longdoMapViews } satisfies DslModule;
