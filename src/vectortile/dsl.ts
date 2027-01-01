/**
 * `@mapconductor/js-elements/vectortile/dsl`: `VectorTileLayer` in ```mapconductor
 * blocks (js-map-dsl), for a site integration to register. Data only.
 *
 * `style` is a style.json next to the document (or a URL). Its relative
 * references are resolved from its own folder by the integration, so a style can
 * name a file beside it: `"url": "geopackage://./data.gpkg"`,
 * `"url": "pmtiles://./basemap.pmtiles"`.
 */
import type { DslModule } from '@mapconductor/js-map-dsl';

export default {
  elements: {
    VectorTileLayer: {
      tag: 'mc-vector-tile-layer',
      client: '@mapconductor/js-elements/vectortile',
      props: {
        id: 'string',
        style: 'style',
        tileSize: 'int',
        opacity: 'number',
        visible: 'bool',
        zIndex: 'int',
        maxZoom: 'int',
        asBasemap: 'bool',
      },
      required: [['style']],
      // The feature of a geopackage:// source a map click hits (read by the element, after onMapClick).
      events: { onClick: 'feature' },
      liveParams: false,
    },
  },
} satisfies DslModule;
