/**
 * `@mapconductor/js-elements/dsl`: for a site integration that loads an
 * element's client module by name. Imports nothing at run time, so it can be
 * loaded where the DSL definitions are (at build time, in Node).
 */
import type { DslModule } from '@mapconductor/js-map-dsl';

/**
 * A DSL module with its elements' client module set to `client`: the
 * integration's page script imports it by name, so it has to be a package the
 * site depends on (the integration's own entry, not js-elements').
 */
export function withClient(dsl: DslModule, client: string): DslModule {
  return {
    ...dsl,
    mapViews: dsl.mapViews?.map((v) => ({ ...v, client })),
    elements: dsl.elements
      ? Object.fromEntries(
          Object.entries(dsl.elements).map(([name, def]) => [name, def.client ? { ...def, client } : def]),
        )
      : undefined,
  };
}
