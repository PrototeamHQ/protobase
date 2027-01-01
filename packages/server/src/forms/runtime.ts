import { anonymousRole, pickView, type FormSource, type FormTemplateModel, type RoleLimit, type ViewModel } from '@protobase/schema'
import type { SingleUse } from '../limits/single-use'
import type { Registry } from '../registry'
import { createFormChallenges, type Difficulty } from './challenge'
import { checkForms, checkSources } from './check-forms'
import type { FormTreeCheck } from './visitor-tree'

export type FormsRuntimeInput = {
  registry: Registry
  /** The app's form templates, each layout already the tree of its page (`formPage`). */
  templates: readonly FormTemplateModel[]
  /** Where forms that live in the database are found: one at most. */
  sources?: readonly FormSource[]
  /** The views, whose names and field hints the forms show. */
  views: readonly ViewModel[]
  /** The roles' limits, where the anonymous role's `create` lists the fields it may set. */
  limits: readonly RoleLimit[]
  /** What the layouts are checked against. */
  check: FormTreeCheck
  env: Record<string, string | undefined>
  /** The app's secret (`secret`), which signs the challenges unless `PROTOBASE_FORMS_SECRET` is set. */
  secret?: string
  /** Where spent challenges are kept, shared by every instance. */
  used: () => SingleUse
  /** The proof-of-work range; tests make it tiny. */
  difficulty?: Difficulty
}

/** The fields the anonymous role may create on `resource`, or `undefined` when it may not create there. */
const anonymousCreates = (limits: readonly RoleLimit[]) => (resource: string) => {
  const held = limits.filter((limit) => limit.role === anonymousRole && limit.capability === `${resource}.create`)
  return held.length === 0 ? undefined : held.flatMap((limit) => limit.fields ?? [])
}

// The view a visitor gets. One for other roles may say what only they should read, so it never stands in
const viewFor = (views: readonly ViewModel[]) => (resource: string): ViewModel =>
  pickView(views, [anonymousRole], resource) ?? { resource, fields: {}, filters: [], layout: [], actions: [] }

/**
 * The app's form templates, checked, with the source of its other forms and the challenges that guard them; `undefined` without any. Fails at startup on
 * a template that cannot be served and when nothing signs the challenges.
 */
export const createFormsRuntime = ({ registry, templates, sources = [], views, limits, check, env, secret: appSecret, used, difficulty }: FormsRuntimeInput) => {
  if (templates.length + sources.length === 0) return undefined
  checkSources(registry, sources)
  const forms = checkForms({ registry, templates, viewOf: viewFor(views), anonymousCreates: anonymousCreates(limits), check })
  const secret = env.PROTOBASE_FORMS_SECRET ?? appSecret ?? env.PROTOBASE_SECRET
  if (!secret) throw new Error('Public forms need a secret to sign their bot checks: set secret in protobase.config.ts, or PROTOBASE_FORMS_SECRET')
  const [source] = sources
  return { forms, ...(source && { source }), challenges: createFormChallenges(secret, used(), { ...(difficulty && { difficulty }) }) }
}

export type FormsRuntime = NonNullable<ReturnType<typeof createFormsRuntime>>
