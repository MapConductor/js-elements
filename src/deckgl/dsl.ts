/**
 * `@mapconductor/js-elements/deckgl/dsl`: the map view of ```mapconductor
 * blocks (js-map-dsl). A site integration registers it.
 * Imports js-for-deckgl's `./state` entry only: no deck.gl at build time.
 * Loaded by Node as it is (no relative imports): the encoding is design.ts's codec.
 */
import { DeckGLDesign } from '@mapconductor/js-for-deckgl/state';
import type { DslModule, MapViewDefinition } from '@mapconductor/js-map-dsl';

/** `DeckGLDesign.Standard` etc., as the map element's params carry them (the `DeckGLDesign` codec). */
const designs: Record<string, unknown> = {};
for (const [name, value] of Object.entries(DeckGLDesign)) {
  if (value instanceof DeckGLDesign) {
    designs[name] = {
      $mc: 'DeckGLDesign',
      v: {
        id: value.id,
        tileUrl: value.tileUrl,
        tileSize: value.tileSize,
        minZoom: value.minZoom,
        maxZoom: value.maxZoom,
        backgroundColor: value.backgroundColor,
        attributionRules: value.attributionRules,
      },
    };
  }
}

const client = '@mapconductor/js-elements/deckgl';

export const deckGLMapViews: MapViewDefinition[] = [
  { name: 'DeckGLMapView', tag: 'mc-deckgl-map-view', client, designs: { namespace: 'DeckGLDesign', values: designs } },
];

export default { mapViews: deckGLMapViews } satisfies DslModule;
