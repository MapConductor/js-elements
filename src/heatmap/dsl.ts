/**
 * `@mapconductor/js-elements/heatmap/dsl`: `HeatmapOverlay { HeatmapPoint { … } }` and
 * `HeatmapOverlay { HeatmapPoints { states = […] } }` in
 * ```mapconductor blocks (js-map-dsl), for a site integration to register. Data only; Android's names.
 */
import type { DslModule } from '@mapconductor/js-map-dsl';

const client = '@mapconductor/js-elements/heatmap';

export default {
  elements: {
    HeatmapOverlay: {
      tag: 'mc-heatmap-overlay',
      client,
      props: { id: 'string', radiusPx: 'int', opacity: 'number', maxIntensity: 'number', tileSize: 'int' },
      required: [],
      events: {},
      liveParams: false,
      children: ['HeatmapPoint', 'HeatmapPoints'],
    },
    HeatmapPoint: {
      tag: 'mc-heatmap-point',
      client,
      props: { id: 'string', position: 'geo', weight: 'number' },
      required: [['position']],
      events: {},
      liveParams: false,
    },
    // Android's HeatmapPoints(states): many points in one element.
    HeatmapPoints: {
      tag: 'mc-heatmap-points',
      client,
      props: { id: 'string', states: 'heatmapPointStates' },
      required: [['states']],
      events: {},
      liveParams: false,
    },
  },
} satisfies DslModule;
