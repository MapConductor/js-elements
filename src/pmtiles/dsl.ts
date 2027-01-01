/**
 * `@mapconductor/js-elements/pmtiles/dsl`: `PMTilesRasterLayer` in ```mapconductor
 * blocks (js-map-dsl), for a site integration to register. Data only; Android's names. `url` is a file: an http(s) URL or
 * a path relative to the document.
 */
import type { DslModule } from '@mapconductor/js-map-dsl';

export default {
  elements: {
    PMTilesRasterLayer: {
      tag: 'mc-pmtiles-raster-layer',
      client: '@mapconductor/js-elements/pmtiles',
      props: {
        id: 'string',
        url: 'asset',
        tileSize: 'int',
        opacity: 'number',
        visible: 'bool',
        zIndex: 'int',
        // One line of Markdown, as an AttributionRule's (the attribution overlay draws HTML).
        attribution: 'inlineMarkdown',
      },
      required: [['url']],
      events: {},
      liveParams: false,
    },
  },
} satisfies DslModule;
