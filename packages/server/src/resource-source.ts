import { isMailTemplate } from './mail/template/is-mail-template'
import type { z } from 'zod'
import { isDialogDefinition, isDocumentDefinition, isLocaleFiles, isPageDefinition, isShellSource, isTranslations, localeTranslations, mergeTranslations, type DialogDefinition, type DocumentDefinition, type PageDefinition } from '@protobase/layout'
import { isFormSource, isFormTemplate } from '@protobase/schema/internal'
import type { AccessSource, BottomBarSource, ComputedReveal, Effect, ReaderDefinition, EventMatch, FileProcessor, Preparer, SyncDefinition, UserMenuSource, ViewModel } from '@protobase/schema'
import { isSubscription } from './webhooks/subscription'

type FieldSource = { schema: z.ZodType; meta: { readOnly: boolean; nullable: boolean; file?: { derive?: Record<string, FileProcessor> } } }

/** What the server needs from a resource builder; every `resource(...)` chain satisfies it. */
export type ResourceSource = AccessSource & {
  readonly state: { fields?: Record<string, FieldSource | null> }
  readonly validators: readonly ((record: any) => Array<{ field: string; path?: readonly (string | number)[]; message: string }> | undefined)[]
  /** What rewrites a create's or update's values before they are written (`.prepare()`), in order. */
  readonly preparers?: readonly Preparer<any>[]
  recordSchema(): z.ZodType
  /** Its values revealed like sensitive fields but computed when asked (`.reveals()`), by name. */
  readonly computedReveals?: Readonly<Record<string, ComputedReveal<any>>>
  /** The code predicates of its events, by event name. */
  eventMatches?(): Record<string, EventMatch<any>>
  /** Its effects, its fields' and its own, by name. */
  effectDefinitions?(): Record<string, Effect>
  /** Its sync with an outside system, with its code. */
  syncDefinition?(): SyncDefinition | undefined
  /** Its reader fields' code, by name. */
  readerDefinitions?(): Record<string, ReaderDefinition>
}

/**
 * Splits a config module (`import * as config from './config'`) into its resources, views, pages, dialogs, documents, subscriptions, form templates, form sources,
 * its texts (an exported `translations()` and the convention's `locales/`, as one) and, when it exports one
 * `userMenu(...)`, the user menu, its `bottomBar(...)` exports in order, and when it exports one `shell(...)`, the shell.
 */
export const configExports = (module: Record<string, unknown>) => {
  const values = Object.values(module)
  const pages = values.filter(isPageDefinition)
  const dialogs = [...new Set(values.filter(isDialogDefinition))]
  const documents = [...new Set(values.filter(isDocumentDefinition))]
  const subscriptions = [...new Set(values.filter(isSubscription))]
  const formTemplates = [...new Set(values.filter(isFormTemplate))]
  const formSources = [...new Set(values.filter(isFormSource))]
  const exportedTexts = values.filter(isTranslations)
  if (exportedTexts.length > 1) throw new Error(`The config module exports ${exportedTexts.length} translations; export one translations({ en, ... })`)
  // The texts of locales/<lng>/<ns>.json, which the convention adds, beside the older exported translations()
  const translations = mergeTranslations([...exportedTexts, ...values.filter(isLocaleFiles).map((files) => localeTranslations(files.languages))])
  const templates = [...new Set(values.filter(isMailTemplate))]
  const named = new Map<string, number>()
  for (const template of templates) named.set(template.name, (named.get(template.name) ?? 0) + 1)
  const twice = [...named].filter(([, count]) => count > 1).map(([name]) => name)
  if (twice.length > 0) throw new Error(`The config module exports two email templates named ${twice.map((name) => `"${name}"`).join(', ')}; give each its own name`)
  const shells = [...new Set(values.filter(isShellSource))]
  if (shells.length > 1) throw new Error(`The config module exports ${shells.length} shells; export one shell(...)`)
  const others = values.filter((value) => !isPageDefinition(value) && !isDialogDefinition(value) && !isDocumentDefinition(value) && !isSubscription(value) && !isFormTemplate(value) && !isFormSource(value) && !isTranslations(value) && !isLocaleFiles(value) && !isMailTemplate(value) && !isShellSource(value)) as Array<{ toModel?: unknown; recordSchema?: unknown; toUserMenuModel?: unknown; toBottomBarModel?: unknown }>
  const buildable = others.filter((value) => typeof value?.toModel === 'function')
  const menus = others.filter((value) => typeof value?.toUserMenuModel === 'function') as unknown as UserMenuSource[]
  const bottomBars = [...new Set(others.filter((value) => typeof value?.toBottomBarModel === 'function'))] as unknown as BottomBarSource[]
  if (menus.length > 1) throw new Error(`The config module exports ${menus.length} user menus; export one userMenu(...)`)
  return {
    resources: buildable.filter((value) => typeof value.recordSchema === 'function') as unknown as ResourceSource[],
    views: buildable.filter((value) => typeof value.recordSchema !== 'function') as unknown as Array<{ toModel(): ViewModel }>,
    pages: pages as PageDefinition[],
    dialogs: dialogs as DialogDefinition[],
    documents: documents as DocumentDefinition[],
    subscriptions,
    formTemplates,
    formSources,
    bottomBars,
    ...(menus[0] && { userMenu: menus[0] }),
    ...(shells[0] && { shell: shells[0] }),
    ...(translations && { translations }),
    templates,
  }
}
