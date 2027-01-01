import type { AnyField } from './field'
import type { RelatedModel, SectionModel } from './model'
import type { Ref } from './refs'
import type { FieldView } from './view-field'
import type { FieldViews, ViewBuilder } from './view'

/** What an app or module can add to a resource from another config. */
export type ResourceExtensionOptions<F extends Record<string, AnyField> = Record<string, AnyField>> = {
  /** New fields by name, built with `f`. Add their columns in the contributor's SQL migration. */
  fields?: F
  /** Display hints for the fields added here, built with the same helpers as `view.fields()`. */
  fieldViews?: (field: <K extends keyof FieldViews<{ readonly $fields: F }> & string>(name: K) => FieldViews<{ readonly $fields: F }>[K]) => FieldView[]
  /** Fields added here to show as columns of the default view's table, and so of the record lines edited in place. */
  columns?: (field: (name: keyof F & string) => Ref) => Ref[]
  /** The column of the table they go before; they go last without it. */
  columnsBefore?: string
  /** Named buttons to append to the default view, built with the same helpers as `view.actions()`. */
  actions?: Parameters<ViewBuilder<never>['actions']>[0]
  /** Sections of additional fields and related lists to append to the standard record page, built with `l.section` and `l.related`. */
  layout?: (field: (name: string) => Ref) => (SectionModel | RelatedModel)[]
}

/** A resource contribution exported from a config folder. */
export type ResourceExtension<N extends string = string, F extends Record<string, AnyField> = Record<string, AnyField>> = ResourceExtensionOptions<F> & {
  /** The kind of config export. */
  readonly kind: 'resource-extension'
  /** The resource to add to, by its declared name. */
  readonly resource: N
}

/**
 * Adds fields, columns, buttons or record page sections to a declared resource. Export the result from `config/index.ts` in
 * the app or module. A module declares a requirement on the module that owns the target.
 * See [Extend a resource](docs/website/src/content/docs/reference/app-modules.md#extend-a-resource).
 */
export const extendResource = <const N extends string, const F extends Record<string, AnyField> = {}>(
  resource: N, options: ResourceExtensionOptions<F>,
): ResourceExtension<N, F> => ({ ...options, kind: 'resource-extension', resource })

/** A config export made with `extendResource()`. */
export const isResourceExtension = (value: unknown): value is ResourceExtension =>
  typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'resource-extension'
