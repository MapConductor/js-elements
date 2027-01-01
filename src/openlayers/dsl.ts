/**
 * `@mapconductor/js-elements/openlayers/dsl`: the map view of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * Loaded by Node as it is (no relative imports, no js-for-openlayers: its
 * designs are OpenLayers objects), so the designs are written out: the ids of
 * js-for-openlayers' constants, as design.ts's codec sends them.
 */
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** `OpenLayersDesign.OpenStreetMap` etc., as the map element's params carry them (the `OpenLayersDesign` codec). */
const designs: Record<string, unknown> = {
  OpenStreetMap: { $mc: 'OpenLayersDesign', v: { id: 'openstreetmap' } },
  None: { $mc: 'OpenLayersDesign', v: { id: 'none' } },
};

const client = '@mapconductor/js-elements/openlayers';

export const openLayersMapViews: MapViewDefinition[] = [
  { name: 'OpenLayersMapView', tag: 'mc-openlayers-map-view', client, designs: { namespace: 'OpenLayersDesign', values: designs } },
];

export default { mapViews: openLayersMapViews } satisfies DslModule;
