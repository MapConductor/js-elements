import { watch } from '@arcgis/core/core/reactiveUtils';
import type MapView from '@arcgis/core/views/MapView';

const BLOCK = 'esri-attribution';
const CONTAINER_CLASSES = ['esri-widget', 'esri-view-attribution', BLOCK];

/**
 * The view's own attribution, drawn into `container` instead of inside the view.
 *
 * Since @arcgis/core 5.x the view draws its attribution itself (`attributionVisible`,
 * `attributionItems`), next to `view.ui` rather than in it, and the Attribution widget
 * is deprecated. In 2D the view sits on a CSS-tilted plane, so its attribution would be
 * squashed and pushed off screen: it is turned off there and the same items are shown
 * here, outside the transform, with the same markup (so Esri's CSS styles it). Esri's
 * terms require the attribution, so it is always shown.
 */
export function mountAttribution(view: MapView, container: HTMLElement): () => void {
  view.attributionVisible = false;

  container.setAttribute('dir', 'ltr');
  container.classList.add(...CONTAINER_CLASSES);
  const sources = document.createElement('div');
  sources.className = `${BLOCK}__sources`;
  sources.tabIndex = 0;
  const poweredBy = document.createElement('div');
  poweredBy.className = `${BLOCK}__powered-by`;
  const link = document.createElement('a');
  link.className = `${BLOCK}__link`;
  link.href = 'https://www.esri.com/';
  link.rel = 'noreferrer';
  link.target = '_blank';
  link.textContent = 'Esri';
  poweredBy.append('Powered by ', link);
  container.append(sources, poweredBy);

  // A long list is cut with an ellipsis; a click shows all of it, as the view's does.
  const toggle = () => sources.classList.toggle(`${BLOCK}__sources--open`);
  sources.addEventListener('click', toggle);

  const handle = watch(
    () => view.attributionItems,
    (items) => {
      sources.textContent = (items ?? []).map((item) => item.text).join(' | ');
    },
    { initial: true },
  );

  return () => {
    handle.remove();
    sources.removeEventListener('click', toggle);
    container.replaceChildren();
    container.classList.remove(...CONTAINER_CLASSES);
    container.removeAttribute('dir');
    if (!view.destroyed) view.attributionVisible = true;
  };
}
