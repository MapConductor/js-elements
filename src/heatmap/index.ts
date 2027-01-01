/**
 * `@mapconductor/js-elements/heatmap`: defines the elements and what a page script uses.
 */
import { HeatmapOverlayElement, HeatmapPointElement, HeatmapPointsElement } from './HeatmapOverlayElement';

const define = (name: string, ctor: CustomElementConstructor) => {
  if (!customElements.get(name)) customElements.define(name, ctor);
};
define('mc-heatmap-overlay', HeatmapOverlayElement);
define('mc-heatmap-point', HeatmapPointElement);
define('mc-heatmap-points', HeatmapPointsElement);

function byId<T extends Element>(id: string, tag: string): T {
  const el = document.getElementById(id);
  if (!el || el.localName !== tag) throw new Error(`MapConductor: no <${tag} id="${id}"> in this page`);
  return el as unknown as T;
}

/** `<HeatmapOverlay id>`: `.state`, `.points`, `.refresh()`. */
export const getHeatmapOverlay = (id: string) => byId<HeatmapOverlayElement>(id, 'mc-heatmap-overlay');
/** `<HeatmapPoint id>`'s state. */
export const getHeatmapPointState = (id: string) => byId<HeatmapPointElement>(id, 'mc-heatmap-point').state;
/** `<HeatmapPoints id>`: `.states = [...]`. */
export const getHeatmapPoints = (id: string) => byId<HeatmapPointsElement>(id, 'mc-heatmap-points');

export { HeatmapOverlayElement, HeatmapPointElement, HeatmapPointsElement };
export type { HeatmapOverlayParams } from './HeatmapOverlayElement';
export * from '@mapconductor/js-heatmap';
