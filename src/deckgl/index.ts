/** `@mapconductor/js-elements/deckgl`: defines the map element. Import it where a map view is used. */
// No CSS: deck.gl draws on a canvas of its own (react-for-deckgl has no style.css either).
import { DeckGLMapViewElement } from './DeckGLMapViewElement';

if (!customElements.get('mc-deckgl-map-view')) customElements.define('mc-deckgl-map-view', DeckGLMapViewElement);

export { DeckGLMapViewElement };
export { DeckGLDesign } from './design';
export type { DeckGLMapViewStateInterface } from '@mapconductor/js-for-deckgl';
