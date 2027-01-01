/**
 * `@mapconductor/js-elements/cesium/dsl`: the map views of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * js-for-cesium has no `./state` entry (its designs hold Cesium imagery
 * providers), so the designs are listed here: js-for-cesium's CesiumDesign constants.
 * Loaded by Node as it is (no relative imports): the encoding is design.ts's codec.
 */
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** Constant name -> id. */
const DESIGN_IDS: Record<string, string> = {
  Default: 'openstreetmap',
  None: 'none',
};

/** `CesiumDesign.Default` etc., as the map element's params carry them (the `CesiumDesign` codec). */
const designs: Record<string, unknown> = {};
for (const [name, id] of Object.entries(DESIGN_IDS)) {
  designs[name] = { $mc: 'CesiumDesign', v: { id } };
}

const client = '@mapconductor/js-elements/cesium';

export const cesiumMapViews: MapViewDefinition[] = [
  { name: 'CesiumMapView', tag: 'mc-cesium-map-view', client, designs: { namespace: 'CesiumDesign', values: designs } },
];

export default { mapViews: cesiumMapViews } satisfies DslModule;
