/**
 * DeckGLDesign across the server/browser boundary, so a page writes
 * `mapDesignType={DeckGLDesign.Dark}` as on Android / React / Vue.
 * Imports js-for-deckgl's `./state` entry only: no deck.gl on the server.
 */
import { DeckGLDesign, type DeckGLDesignParams } from '@mapconductor/js-for-deckgl/state';
import { registerCodec } from '@mapconductor/js-elements/codec';

const builtIn = new Map<string, DeckGLDesign>();
for (const value of Object.values(DeckGLDesign)) {
  if (value instanceof DeckGLDesign) builtIn.set(value.id, value);
}

/** What the codec carries: the design's params, enough to rebuild it in the browser. */
export const encodeDeckGLDesign = (d: DeckGLDesign): DeckGLDesignParams => ({
  id: d.id,
  tileUrl: d.tileUrl,
  tileSize: d.tileSize,
  minZoom: d.minZoom,
  maxZoom: d.maxZoom,
  backgroundColor: d.backgroundColor,
  attributionRules: d.attributionRules,
});

registerCodec<DeckGLDesign>({
  name: 'DeckGLDesign',
  test: (v): v is DeckGLDesign => v instanceof DeckGLDesign,
  encode: encodeDeckGLDesign,
  decode: (v) => {
    const params = v as DeckGLDesignParams;
    // A built-in design comes back as the same object (identity matters to `===` checks in apps).
    // Only the id is needed for one (what the DSL sends); otherwise all of it must match.
    const known = builtIn.get(params.id);
    if (known && (params.tileUrl === undefined || JSON.stringify(encodeDeckGLDesign(known)) === JSON.stringify(params))) {
      return known;
    }
    return new DeckGLDesign(params);
  },
});

export { DeckGLDesign };
export type { DeckGLDesignParams };
