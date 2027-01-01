import { decodeParams } from './codec';
import { afterMoves, deferDisconnect, hostOf } from './scope';

/** What `ResetButton { … }` sends. */
export interface ResetButtonParams {
  /** `"right top"` (the default): where on the map, as a marker label's `labelPosition` is written. */
  position?: string;
  /** The button's accessible name and tooltip. */
  label?: string;
}

const MARGIN_PX = 10;
const SIZE_PX = 32;
const STYLE_ID = 'mapconductor-reset-button-style';

/** A circular arrow (16 × 16 view box), drawn in the text colour. */
const ICON =
  '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" ' +
  'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M13.2 8.6A5.3 5.3 0 1 1 11.6 4"/><path d="M13.4 1.9v3.4H10"/></svg>';

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.mc-reset-button {
  position: absolute;
  z-index: 900;
  width: ${SIZE_PX}px;
  height: ${SIZE_PX}px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #fff;
  color: #333;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
  cursor: pointer;
}
.mc-reset-button:hover { background: #f2f2f2; }
.mc-reset-button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.mc-reset-button.mc-reset-spin svg { animation: mc-reset-spin 0.6s ease; }
@keyframes mc-reset-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
`;
  document.head.appendChild(style);
}

/** `left` / `top` / `transform` for `"<left|center|right> <top|center|bottom>"`. */
function placement(position: string): string {
  const [h = 'right', v = 'top'] = position.trim().split(/\s+/);
  const x = h === 'left' ? `left:${MARGIN_PX}px` : h === 'center' ? 'left:50%' : `right:${MARGIN_PX}px`;
  const y = v === 'top' ? `top:${MARGIN_PX}px` : v === 'center' ? 'top:50%' : `bottom:${MARGIN_PX + 20}px`;
  const tx = h === 'center' ? '-50%' : '0';
  const ty = v === 'center' ? '-50%' : '0';
  return `${x};${y};transform:translate(${tx}, ${ty})`;
}

/**
 * `<mc-reset-button>`: a round button over the map that puts the map back as
 * the page wrote it (`MapViewElement.reset()`). The DSL's `ResetButton`.
 *
 * The element itself stays hidden among the map's children; the button goes
 * on the map, where the page can place it away from the provider's own UI.
 * The bottom row stays above the attribution line.
 */
export class ResetButtonElement extends HTMLElement {
  static observedAttributes = ['params'];
  private button: HTMLButtonElement | null = null;
  private attached = false;

  connectedCallback(): void {
    if (this.attached) return;
    afterMoves(this, () => {
      if (!this.attached) this.attach();
    });
  }

  disconnectedCallback(): void {
    deferDisconnect(this, () => this.detach());
  }

  attributeChangedCallback(): void {
    if (this.button) this.update(this.button);
  }

  private get params(): ResetButtonParams {
    return decodeParams<ResetButtonParams>(this.getAttribute('params')) ?? {};
  }

  private attach(): void {
    const host = hostOf(this) as (HTMLElement & { reset?(): void }) | null;
    if (!host) return;
    this.attached = true;
    ensureStyle();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mc-reset-button';
    button.innerHTML = ICON;
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      host.reset?.();
      // One turn of the arrow: the press is seen even when nothing had changed.
      button.classList.remove('mc-reset-spin');
      void button.offsetWidth;
      button.classList.add('mc-reset-spin');
    });
    button.addEventListener('animationend', () => button.classList.remove('mc-reset-spin'));
    // Keep the map from taking a press on the button as its own (pan, click).
    for (const type of ['pointerdown', 'mousedown', 'touchstart', 'dblclick', 'wheel']) {
      button.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }
    this.update(button);
    host.append(button);
    this.button = button;
  }

  private update(button: HTMLButtonElement): void {
    const { position = 'right top', label = 'Reset the map' } = this.params;
    button.style.cssText = placement(position);
    button.title = label;
    button.setAttribute('aria-label', label);
  }

  private detach(): void {
    this.attached = false;
    this.button?.remove();
    this.button = null;
  }
}
