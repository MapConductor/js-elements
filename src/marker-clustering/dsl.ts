/**
 * `@mapconductor/js-elements/marker-clustering/dsl`: `MarkerClusterGroup { Marker { … } }`
 * in ```mapconductor blocks (js-map-dsl), for a site integration to register. Data only; Android's names (the options of the
 * MarkerClusterGroup Composable that are values, not functions).
 */
import type { DslModule } from '@mapconductor/js-map-dsl';

export default {
  elements: {
    MarkerClusterGroup: {
      tag: 'mc-marker-cluster-group',
      client: '@mapconductor/js-elements/marker-clustering',
      props: {
        id: 'string',
        clusterRadiusPx: 'number',
        minClusterSize: 'int',
        expandMargin: 'number',
        spiderfyMinZoom: 'number',
        spiderfyMarkerSizePx: 'number',
        spiderfyMarkerMarginPx: 'number',
        spiderfyLegColor: 'color',
        spiderfyLegWidth: 'dp',
        enableZoomAnimation: 'bool',
        enablePanAnimation: 'bool',
        zoomAnimationDurationMillis: 'int',
        // The icon by the number of markers: Android's clusterIconProvider, as values.
        clusterIcons: 'clusterIcons',
      },
      required: [],
      events: {},
      // The element reads its options once (a changed option re-creates the strategy).
      liveParams: false,
      children: ['Marker', 'Markers'],
      // The markers inside are the group's, not the map's (its component writes data-mc-map).
      mapScope: true,
    },
  },
} satisfies DslModule;
