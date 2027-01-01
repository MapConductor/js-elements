/**
 * `@mapconductor/js-elements/interpreter`: the interpreter of ```mapconductor
 * blocks that have vars or events (js-map-dsl). A site integration loads it
 * only on pages that have such a block.
 *
 * The integration wrote the map as `<mc-*>` elements for the vars' initial
 * values, plus the syntax tree in a `<script type="application/mapconductor+json">`
 * (DSL_SCRIPT_TYPE). Here every event runs its handler; when a var changed,
 * the map block is evaluated again and the elements are added, removed or
 * given their new params (their own sync then updates the states the map
 * draws). Nothing in the block runs as JavaScript.
 */
import { createGeoPoint, createGeoRectBounds, type GeoPoint, type MapCameraPosition } from '@mapconductor/js-sdk-core';
import { decodeParams } from './codec';
import {
  MapDslError,
  ELEMENTS,
  MAP_VIEW_EVENTS,
  type ElementDef,
  type ValueType,
  type Event,
  type Pos,
  type Program,
  extraValue,
  initVars,
  renderChildren,
  runHandler,
  toParam,
  valueText,
  type EvalContext,
  type Rendered,
  type StateAccess,
  type Value,
} from '@mapconductor/js-map-dsl';
import { DSL_SCRIPT_TYPE } from './constants';

export { DSL_SCRIPT_TYPE };
import './index';

type Json = Record<string, unknown>;

const geoValue = (p: { latitude: number; longitude: number; altitude?: number | null }): Value =>
  p.altitude ? { k: 'geo', lat: p.latitude, lng: p.longitude, alt: p.altitude } : { k: 'geo', lat: p.latitude, lng: p.longitude };

function cameraValue(c: MapCameraPosition): Value {
  return {
    k: 'obj',
    name: 'MapCameraPosition',
    args: { position: geoValue(c.position), zoom: c.zoom, bearing: c.bearing, tilt: c.tilt },
  };
}

/**
 * A feature a data layer's onClick hands over (GeoJSON, KML): `feature.id` and
 * `feature.properties.<name>` (its text, number and true/false properties).
 */
function featureValue(
  feature: { id?: string | number | null; sourceLayer?: string; properties?: Readonly<Record<string, unknown>> } | null,
): Value {
  if (!feature) return null;
  const properties: Record<string, Value> = {};
  for (const [name, v] of Object.entries(feature.properties ?? {})) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) properties[name] = v;
  }
  const args: Record<string, Value> = {
    id: feature.id ?? null,
    properties: { k: 'obj', name: 'Feature.properties', args: properties },
  };
  // A vector tile layer's feature: the source layer (a GeoPackage's table) it is in.
  if (feature.sourceLayer !== undefined) args.sourceLayer = feature.sourceLayer;
  return { k: 'obj', name: 'Feature', args };
}

/**
 * An element whose features are hit-tested on a map click (a data layer: its
 * state's `processClick`). True when a feature took the click.
 */
interface MapClickTarget extends HTMLElement {
  processMapClick(point: GeoPoint): boolean;
}

/** A property of a state, as a DSL value. */
function fromJs(js: unknown, type: ValueType): Value {
  if (js === null || js === undefined) return null;
  switch (type) {
    case 'geo': return geoValue(js as GeoPoint);
    case 'geoList': return { k: 'list', items: (js as GeoPoint[]).map(geoValue) };
    case 'holes': return { k: 'list', items: (js as GeoPoint[][]).map((ring) => fromJs(ring, 'geoList')) };
    case 'bounds': {
      const b = js as { southWest: GeoPoint | null; northEast: GeoPoint | null };
      return { k: 'obj', name: 'GeoRectBounds', args: { southWest: fromJs(b.southWest, 'geo'), northEast: fromJs(b.northEast, 'geo') } };
    }
    case 'color': return { k: 'color', css: String(js) };
    case 'argb': {
      const n = Number(js) >>> 0;
      const hex = (x: number) => x.toString(16).padStart(2, '0');
      return { k: 'color', css: `#${hex((n >>> 16) & 255)}${hex((n >>> 8) & 255)}${hex(n & 255)}${hex(n >>> 24)}` };
    }
    case 'animation': return { k: 'enum', ns: 'MarkerAnimation', name: String(js) };
    case 'extra': return extraValue(js);
    case 'string': case 'number': case 'int': case 'bool':
      return js as Value;
    default:
      throw new MapDslError(`A ${type} cannot be read in the DSL`, null);
  }
}

/** A DSL value as a property of a state. */
function toJs(value: Value, type: ValueType, pos: Pos, ctx: EvalContext): unknown {
  const param = toParam(value, type, pos, ctx);
  if (param === null) return null;
  type P = { latitude: number; longitude: number; altitude?: number };
  switch (type) {
    case 'geo': return createGeoPoint(param as P);
    case 'geoList': return (param as P[]).map(createGeoPoint);
    case 'holes': return (param as P[][]).map((ring) => ring.map(createGeoPoint));
    case 'bounds': {
      const b = param as { southWest: P; northEast: P };
      return createGeoRectBounds({ southWest: createGeoPoint(b.southWest), northEast: createGeoPoint(b.northEast) });
    }
    case 'icon': return decodeParams<{ v: unknown }>(JSON.stringify({ v: param })).v;
    default: return param;
  }
}

class MapScript {
  private readonly ctx: EvalContext;
  private readonly program: Program;
  private readonly map: HTMLElement;
  private revision = 0;
  /** The params last given to an element that reads them once (liveParams: false). */
  private readonly given = new WeakMap<HTMLElement, string>();
  /** Elements with a feature onClick, hit-tested on a map click. */
  private readonly hitTargets = new WeakSet<HTMLElement>();

  constructor(map: HTMLElement, mapId: string, program: Program, extensions: Record<string, ElementDef> = {}) {
    this.map = map;
    this.program = program;
    const elements = { ...ELEMENTS, ...extensions };
    const states: StateAccess = {
      read: (kind, state, prop) => fromJs((state as Json)[prop], elements[kind].props[prop]),
      write: (_kind, state, prop, value, type, pos) => {
        (state as Json)[prop] = toJs(value, type, pos, this.ctx);
      },
    };
    this.ctx = { mapId, mapView: null, vars: new Map(), states, elements };
    initVars(program, this.ctx);
    for (const event of program.root.events) {
      const arg = MAP_VIEW_EVENTS[event.name];
      (map as unknown as Json)[event.name] = (js: unknown) =>
        this.fire(event, arg === 'point' ? geoValue(js as GeoPoint) : arg === 'camera' ? cameraValue(js as MapCameraPosition) : undefined);
    }
    // A data layer's onClick: on Android the page calls layerState.processClick from
    // onMapClick and handles the map click only when no feature took it. Here the
    // interpreter does that, topmost layer first.
    const onMapClick = (map as unknown as Json).onMapClick as ((p: GeoPoint) => void) | undefined;
    (map as unknown as Json).onMapClick = (point: GeoPoint) => {
      const layers = [...this.map.querySelectorAll<HTMLElement>(':scope > [data-mc-dsl-key]')].reverse();
      for (const el of layers) {
        if (this.hitTargets.has(el) && (el as MapClickTarget).processMapClick(point)) return;
      }
      onMapClick?.(point);
    };
    // ResetButton (MapViewElement.reset()): every var as declared, then the
    // elements as the block says (a render gives every element its params again).
    map.addEventListener('mc-reset', () => this.reset());
    this.render();
  }

  reset(): void {
    this.ctx.vars.clear();
    try {
      initVars(this.program, this.ctx);
    } catch (e) {
      console.error(`MapConductor: ${this.map.id}:`, e instanceof Error ? e.message : e);
      return;
    }
    this.render();
  }

  get vars(): Map<string, Value> {
    return this.ctx.vars;
  }

  fire(event: Event, arg: Value | Value[] | undefined): void {
    const { changed, error } = runHandler(event, arg, this.ctx);
    if (error) console.error(`MapConductor: ${event.name} of ${this.map.id}:`, error instanceof Error ? error.message : error);
    if (changed) this.render();
  }

  render(): void {
    let items: Rendered[];
    try {
      items = renderChildren(this.program, this.ctx);
    } catch (e) {
      console.error(`MapConductor: ${this.map.id}:`, e instanceof Error ? e.message : e);
      return;
    }
    this.renderInto(this.map, items, ++this.revision);
  }

  /** Makes the DSL elements directly in `container` the `items` (recursively for a group). */
  private renderInto(container: HTMLElement, items: Rendered[], revision: number): void {
    const current = new Map<string, HTMLElement>();
    for (const el of container.querySelectorAll<HTMLElement>(':scope > [data-mc-dsl-key]')) current.set(el.id, el);
    for (const item of items) {
      let el = current.get(item.key);
      current.delete(item.key);
      const once = this.ctx.elements?.[item.name]?.liveParams === false;
      const paramsNow = JSON.stringify(item.params);
      const stale = el && once && this.given.has(el) && this.given.get(el) !== paramsNow;
      if (el && (el.localName !== item.tag || el.dataset.mcDslNid !== String(item.nid) || stale)) {
        el.remove();
        el = undefined;
      }
      // The revision makes every element take its params again: what the block
      // says wins over what a handler wrote into the state (as on Android).
      const params = JSON.stringify({ ...item.params, $rev: revision });
      const created = !el;
      if (!el) {
        el = this.create(item);
        el.setAttribute('params', once ? paramsNow : params);
      } else if (!once) {
        el.setAttribute('params', params);
      }
      if (once) this.given.set(el, paramsNow);
      // A group's elements first, so that they are there when the group connects.
      if (item.children.length || item.mapScope) this.renderInto(el, item.children, revision);
      if (created) container.append(el);
      // A bubble's {{ … }}: the vars' values now.
      if (item.markdown !== null) {
        for (const span of el.querySelectorAll<HTMLElement>('[data-mc-value]')) {
          span.textContent = valueText(span.dataset.mcValue!, this.ctx);
        }
      }
      this.wire(el, item);
    }
    for (const el of current.values()) el.remove();
  }

  private create(item: Rendered): HTMLElement {
    const el = document.createElement(item.tag);
    el.id = item.key;
    el.setAttribute('data-mc-dsl-key', '');
    el.dataset.mcDslNid = String(item.nid);
    if (item.mapScope) el.setAttribute('data-mc-map', '');
    if (item.children.length || item.mapScope) {
      el.style.display = 'contents';
      return el;
    }
    if (item.markdown === null) {
      el.hidden = true;
      return el;
    }
    el.setAttribute('style', 'display:block;position:absolute;left:0;top:0;visibility:hidden');
    const body = document.createElement('div');
    body.className = 'mc-info-bubble';
    const template = document.getElementById(`${this.ctx.mapId}-content-${item.nid}`) as HTMLTemplateElement | null;
    if (template) body.append(template.content.cloneNode(true));
    el.append(body);
    return el;
  }

  /** Hands the element's state its event handlers (again after a sync, which resets them). */
  private wire(el: HTMLElement, item: Rendered): void {
    if (!item.events.length) return;
    const defs = this.ctx.elements?.[item.name]?.events ?? {};
    // An element that reads map clicks itself (VectorTileLayer: asynchronously,
    // after onMapClick) takes its feature handler on the element.
    if ((el as { handlesMapClicks?: boolean }).handlesMapClicks) {
      for (const event of item.events) {
        if (defs[event.name] !== 'feature') continue;
        (el as unknown as Json)[event.name] = (feature: Parameters<typeof featureValue>[0], position: GeoPoint) =>
          this.fire(event, [featureValue(feature), geoValue(position)]);
      }
      return;
    }
    // Markers { source }: each marker's state (the file's, as they come), Marker's events.
    const stateKind = this.ctx.elements?.[item.name]?.stateKind;
    if (stateKind) {
      const handlers: Json = {};
      for (const event of item.events) {
        handlers[event.name] = (s: { id: string }) => this.fire(event, { k: 'state', kind: stateKind, id: s.id, ref: s });
      }
      (el as unknown as { handlers: Json }).handlers = handlers;
      return;
    }
    const state = (el as unknown as { state?: Json }).state;
    if (!state) return;
    for (const event of item.events) {
      if (defs[event.name] === 'feature') {
        state[event.name] = (feature: Parameters<typeof featureValue>[0], position: GeoPoint) =>
          this.fire(event, [featureValue(feature), geoValue(position)]);
        if (typeof (el as Partial<MapClickTarget>).processMapClick === 'function') this.hitTargets.add(el);
        else console.error(`MapConductor: <${item.tag}> cannot hit-test a map click for ${event.name}`);
        continue;
      }
      if (defs[event.name] === 'event') {
        // Android's PolylineEvent etc.: `event.state`, `event.clicked`.
        state[event.name] = (e: { state: { id: string }; clicked: GeoPoint }) =>
          this.fire(event, {
            k: 'obj',
            name: `${item.name}Event`,
            args: { state: { k: 'state', kind: item.name, id: e.state.id, ref: e.state }, clicked: geoValue(e.clicked) },
          });
        continue;
      }
      state[event.name] = (s: { id: string }) => this.fire(event, { k: 'state', kind: item.name, id: s.id, ref: s });
    }
  }
}

const scripts = new Map<string, MapScript>();
const started = new WeakSet<Element>();

/** Starts the interpreter of every block on the page not started yet. */
export async function startMapScripts(root: ParentNode = document): Promise<void> {
  for (const script of root.querySelectorAll<HTMLScriptElement>(`script[type="${DSL_SCRIPT_TYPE}"]`)) {
    if (started.has(script)) continue;
    started.add(script);
    const { mapId, program, elements } = JSON.parse(script.textContent ?? '{}') as {
      mapId: string;
      program: Program;
      elements?: Record<string, ElementDef>;
    };
    const map = document.getElementById(mapId);
    if (!map) continue;
    // The map element's own fields (onMapClick, ...) exist once it is upgraded.
    await customElements.whenDefined(map.localName);
    const mapScript = new MapScript(map, mapId, program, elements);
    scripts.set(mapId, mapScript);
    for (const resolve of waiting.get(mapId) ?? []) resolve(mapScript);
    waiting.delete(mapId);
  }
}

/** A var's value as a page script sees it: coordinates as GeoPoints, a marker as its state. */
function valueToJs(v: Value | undefined): unknown {
  if (v === undefined || v === null || typeof v !== 'object') return v;
  switch (v.k) {
    case 'geo': return createGeoPoint({ latitude: v.lat, longitude: v.lng, altitude: v.alt });
    case 'state': return v.ref;
    case 'list': return v.items.map(valueToJs);
    case 'color': return v.css;
    case 'dp': return v.v;
    case 'enum': return v.name;
    default: return v;
  }
}

/** What a page script writes, as a var's value. */
function jsToValue(js: unknown): Value {
  if (js === undefined || js === null) return null;
  if (typeof js === 'number' || typeof js === 'string' || typeof js === 'boolean') return js;
  if (Array.isArray(js)) return { k: 'list', items: js.map(jsToValue) };
  const o = js as Record<string, unknown>;
  if (typeof o.latitude === 'number' && typeof o.longitude === 'number' && !('id' in o)) {
    return geoValue(o as { latitude: number; longitude: number; altitude?: number });
  }
  if (typeof o.id === 'string' && 'position' in o) return { k: 'state', kind: 'Marker', id: o.id, ref: js };
  throw new Error('MapConductor: a var holds a number, a string, true/false, null, a coordinate or a marker state');
}

const waiting = new Map<string, ((script: MapScript) => void)[]>();

function varsOf(mapId: string, script: MapScript): { vars: Record<string, unknown> } {
  const vars = new Proxy({} as Record<string, unknown>, {
    get: (_t, name: string) => valueToJs(script.vars.get(name)),
    set: (_t, name: string, value: unknown) => {
      if (!script.vars.has(name)) throw new Error(`MapConductor: no var "${name}" in ${mapId}`);
      script.vars.set(name, jsToValue(value));
      script.render();
      return true;
    },
    has: (_t, name: string) => script.vars.has(name),
    ownKeys: () => [...script.vars.keys()],
    getOwnPropertyDescriptor: (_t, name: string) =>
      script.vars.has(name) ? { enumerable: true, configurable: true, value: valueToJs(script.vars.get(name)) } : undefined,
  });
  return { vars };
}

/** The vars of a block's map, by the map's id: read and write them from a page script. */
export function getMapScript(mapId: string): { vars: Record<string, unknown> } {
  const script = scripts.get(mapId);
  if (!script) throw new Error(`MapConductor: no \`\`\`mapconductor map with id="${mapId}" that has vars`);
  return varsOf(mapId, script);
}

/** `getMapScript`, once the block's map has started (a page script may run before the interpreter). */
export function whenMapScript(mapId: string): Promise<{ vars: Record<string, unknown> }> {
  const script = scripts.get(mapId);
  if (script) return Promise.resolve(varsOf(mapId, script));
  return new Promise((resolve) => {
    const list = waiting.get(mapId) ?? [];
    list.push((s) => resolve(varsOf(mapId, s)));
    waiting.set(mapId, list);
  });
}
