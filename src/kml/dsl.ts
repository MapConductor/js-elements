/**
 * `@mapconductor/js-elements/kml/dsl`: `KMLLayer` in ```mapconductor blocks
 * (js-map-dsl), for a site integration to register.
 * Data only. As GeoJSONLayer: Android's names, except `source` (the file).
 */
import type { DslModule } from '@mapconductor/js-map-dsl';

export default {
  elements: {
    KMLLayer: {
      tag: 'mc-kml-layer',
      client: '@mapconductor/js-elements/kml',
      props: {
        id: 'string',
        source: 'asset',
        tileSize: 'int',
        opacity: 'number',
        strokeColor: 'argb',
        fillColor: 'argb',
        strokeWidth: 'number',
        pointRadius: 'number',
        visible: 'bool',
        minZoom: 'int',
        maxZoom: 'int',
      },
      required: [['source']],
      // KMLLayerState's onClick: the interpreter hit-tests map clicks (processMapClick).
      events: { onClick: 'feature' },
      liveParams: false,
    },
  },
} satisfies DslModule;
