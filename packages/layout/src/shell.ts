import type { ActionModel } from '@protobase/schema'
import { parseTemplatePath, templatePlaceholders, viewActions, type ViewActions } from '@protobase/schema/internal'
import { parseCondition } from './condition'
import { structureProblems } from './check-structure'
import type { LayoutNode } from './node'

// The app's shell around its pages: trees in the top bar and in a banner below it, actions of the app itself in the top
// bar, and what the sign-in page offers. The app's config module exports one `shell(...)` and each server plugin may add
// one; the server joins them in that order, checks them as it starts and prunes them per caller in `/meta`.

/**
 * A button under a sign-in notice: an `https:` link that opens in a new tab, or with `action` the shell's own action of
 * that name, such as a flow whose dialog shows the steps to use a template, which runs for someone not signed in.
 */
export type SignInNoticeLink = { label: string; href: string; action?: never } | { label: string; action: string; href?: never }

/**
 * A notice above the sign-in form, with buttons under it (`SignInNoticeLink`), such as "This is a demo: sign in with the
 * account filled in." Its `text` may hold several lines, one per `\n`, and parts in bold between `**`, such as
 * `You are a guest of **Acme**.\nYour access ends **tomorrow**.` With `when`, a condition on the sign-in page's reads
 * (`signIn.data`), such as `@data.demo.open = true`, it shows only once a read answered so. With `place: 'bar'` it sits
 * in a bar across the top of the page, its buttons beside its text, rather than above the form. With `everywhere: true`
 * it shows on every page someone signed out sees, such as Forgot password, the sign-up steps, the emailed code and a
 * reset or invitation link, not on the sign-in step alone.
 */
export type SignInNotice = { text: string; links?: SignInNoticeLink[]; when?: string; place?: 'bar'; everywhere?: boolean }

/** What the sign-in form comes filled in with, such as a demo app's shared account. What someone types replaces it. */
export type SignInPrefill = { email?: string; password?: string }

/**
 * A one-time code in the address that signs someone in, such as `?access=<code>`: before sign-in the page takes `param`
 * out of the address and posts `{ code, path }` to the API function `function`, then goes where its `{ url }` answer
 * says, an `https:` URL or a path of the app. Only the page spends it, never a link preview. Someone signed in has
 * nothing to trade: the page only takes the code out of the address.
 */
export type SignInRedeem = { param: string; function: string }

/**
 * The sign-in page's options: its form filled in, codes in the address redeemed, notices above it, and the reads of
 * public API functions it makes before anyone signs in, which the notices' conditions read as `@data.<name>.<key>`.
 */
export type SignInOptions = { prefill?: SignInPrefill; redeem?: SignInRedeem[]; notices?: SignInNotice[]; data?: Record<string, ShellRead> }

/**
 * A shell read read again while the page opened at an address `when` holds of, such as `@params.upgrade = 'done'`
 * after a payment page sent the person back: every `every` seconds while the tab is in view, until `until` holds of its
 * answer, such as `@data.billing.subscribed = true`, or it was read `times` times. Until then it holds nothing, so what
 * reads it waits, such as an Upgrade button that must not show before the payment is confirmed; then it holds its last
 * answer. It reads at the address it started at to the end, even once that address changes.
 */
export type ShellReadPoll = { when: string; until: string; every: number; times: number }

/**
 * A read of the shell: the answer of `GET /api/functions/<function>` with `query`, read as each page of the app opens,
 * as the reader. `{{@params.<name>}}` in a query value is the page address's query parameter of that name, empty
 * without one. Conditions and slots of the shell's trees and actions read it as `@data.<name>.<key>`, in the browser,
 * as it is an answer of the moment and no fact of the session. With `poll`, it reads again until a condition holds.
 */
export type ShellRead = { function: string; query?: Record<string, string | number | boolean>; poll?: ShellReadPoll }

/** The shell as one `shell(...)` declares it, and as the server joins them. */
export type ShellModel = {
  /** Trees drawn at the end of the top bar, before its built-in buttons. */
  topBar: LayoutNode[]
  /**
   * Trees drawn after everything else the app puts in the top bar, its browser plugins' top-bar actions too, before its
   * built-in buttons: an item that stays last, such as Connect AI after Upgrade.
   */
  topBarEnd: LayoutNode[]
  /** Trees drawn in a banner below the top bar, across the page. */
  banner: LayoutNode[]
  /** The app's own actions in the top bar: links, and flows of dialogs, calls and a go step, on no record. */
  actions: ActionModel[]
  /** The shell's function reads, by name, which its trees' and actions' conditions read as `@data.<name>`. */
  data: Record<string, ShellRead>
  signIn: SignInOptions
}

/** The actions a shell may have: a link, or a flow of dialogs and API calls that may end by going where a call's answer says. */
export type ShellActions = Pick<ViewActions, 'link' | 'flow'>

export type ShellOptions = {
  topBar?: LayoutNode
  /** A tree drawn after everything else the app puts in the top bar; see `ShellModel.topBarEnd`. */
  topBarEnd?: LayoutNode
  banner?: LayoutNode
  actions?: (a: ShellActions) => ActionModel[]
  data?: Record<string, ShellRead>
  signIn?: { prefill?: SignInPrefill; redeem?: SignInRedeem | SignInRedeem[]; notice?: SignInNotice; data?: Record<string, ShellRead> }
}

export type ShellSource = { readonly kind: 'shell'; toShellModel(): ShellModel }

const shellActions: ShellActions = { link: viewActions.link, flow: viewActions.flow }

// A tree places the shell's own actions by name, such as in a `Menu`, which then leave the bar's buttons
const treeProblems = (slot: string, tree: LayoutNode | undefined, pageActions: ReadonlySet<string>) => (tree ? structureProblems(tree, undefined, { slot: true, pageActions }).map((problem) => `${slot}: ${problem}`) : [])

const readName = /^[a-z][a-z0-9_]*$/

// A read's name is what `@data.<name>` takes, and its query reads the page's address only, as no record is around the shell
const readProblems = (data: Record<string, ShellRead>) =>
  Object.entries(data).flatMap(([name, read]) => [
    ...(readName.test(name) ? [] : [`data: "${name}" is no read's name, which is lowercase words joined by _, such as billing`]),
    ...Object.entries(read.query ?? {}).flatMap(([key, value]) =>
      typeof value === 'string' && !templatePlaceholders(value).every(isAddressSlot) ? [`data "${name}": query "${key}" takes only {{@params.<name>}}, a query parameter of the page's address, as no record is around the shell`] : [],
    ),
    ...(read.poll ? pollProblems(name, read.poll).map((problem) => `data "${name}": poll ${problem}`) : []),
  ])

// The sign-in page's reads are made before anyone signs in, with a query of fixed values, and a notice's condition reads
// only them, as nothing else is known there
const signInReadProblems = ({ data = {}, notice }: NonNullable<ShellOptions['signIn']>): string[] => [
  ...Object.entries(data).flatMap(([name, read]) => [
    ...(readName.test(name) ? [] : [`signIn.data: "${name}" is no read's name, which is lowercase words joined by _, such as demo`]),
    ...Object.entries(read.query ?? {}).flatMap(([key, value]) => (typeof value === 'string' && value.includes('{{') ? [`signIn.data "${name}": query "${key}" takes no {{…}}, as nobody has signed in`] : [])),
    ...(read.poll ? [`signIn.data "${name}": takes no poll`] : []),
  ]),
  ...(notice?.when === undefined ? [] : noticeWhenProblems(notice.when, new Set(Object.keys(data)))),
  ...(notice?.place === undefined || notice.place === 'bar' ? [] : [`signIn.notice: "place" is bar, for a bar across the top of the page, or left out`]),
  ...(notice?.everywhere === undefined || typeof notice.everywhere === 'boolean' ? [] : [`signIn.notice: "everywhere" is true or false`]),
]

const noticeWhenProblems = (when: string, reads: ReadonlySet<string>): string[] => {
  const parsed = parseCondition(when)
  if (!parsed.ok) return [`signIn.notice: "when" is not a valid condition: ${parsed.message}`]
  const other = parsed.paths.find((path) => { const [prefix, name, key] = path.split('.'); return prefix !== '@data' || name === undefined || !reads.has(name) || key === undefined })
  return other === undefined ? [] : [`signIn.notice: "when" names ${other}, but it reads only signIn.data's reads, as @data.<name>.<key>`]
}

const isAddressSlot = (path: string) => {
  const parsed = parseTemplatePath(path)
  return parsed?.kind === 'data' && parsed.variable === 'params' && parsed.names.length === 1
}

const wholeNumber = (value: unknown, least: number, most: number) => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most

// What a poll's condition may name: the page's address, and for `until` also the read's own answer
const conditionProblem = (prop: string, when: unknown, reads: (path: string) => boolean, names: string): string | undefined => {
  if (typeof when !== 'string') return `"${prop}" is required, a condition`
  const parsed = parseCondition(when)
  if (!parsed.ok) return `"${prop}" is not a valid condition: ${parsed.message}`
  const other = parsed.paths.find((path) => !reads(path))
  return other === undefined ? undefined : `"${prop}" names ${other}, but it reads ${names} only`
}

const pollProblems = (name: string, poll: ShellReadPoll): string[] => {
  const address = (path: string) => /^@params\.[^.]+$/.test(path)
  const answer = (path: string) => address(path) || path.startsWith(`@data.${name}.`)
  return [
    conditionProblem('when', poll.when, address, '@params.<name>, the page address'),
    conditionProblem('until', poll.until, answer, `@data.${name}.<key>, its own answer, and @params.<name>`),
    wholeNumber(poll.every, 1, 3600) ? undefined : '"every" is how many seconds between reads, a whole number from 1 to 3600',
    wholeNumber(poll.times, 1, 100) ? undefined : '"times" is how many reads at most, a whole number from 1 to 100',
  ].filter((problem): problem is string => problem !== undefined)
}

/**
 * The app's shell: `topBar` and `banner` trees, which read what a page's tree reads outside a record, conditions on the
 * reader such as `@session.guest = true`, and the shell's `data` reads as `@data.<name>`; `actions`, links and flows of
 * the app itself in the top bar, whose `when` reads the reader, decided on the server, or the shell's reads, decided in
 * the browser; `data`, function reads of the shell; and `signIn`, the sign-in page's options. Checks the trees' structure
 * right away; what they name is checked against the app when the server starts.
 */
export const shell = (options: ShellOptions): ShellSource => {
  const actions = options.actions?.(shellActions) ?? []
  const names = new Set(actions.map((action) => action.name))
  const problems = [...treeProblems('topBar', options.topBar, names), ...treeProblems('topBarEnd', options.topBarEnd, names), ...treeProblems('banner', options.banner, names), ...readProblems(options.data ?? {}), ...signInReadProblems(options.signIn ?? {})]
  if (problems.length > 0) throw new Error(`The shell is not a valid layout:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  const { prefill, redeem, notice, data: signInData } = options.signIn ?? {}
  const model: ShellModel = {
    topBar: options.topBar ? [options.topBar] : [],
    topBarEnd: options.topBarEnd ? [options.topBarEnd] : [],
    banner: options.banner ? [options.banner] : [],
    actions,
    data: options.data ?? {},
    signIn: {
      ...(prefill && { prefill }),
      ...(redeem && { redeem: Array.isArray(redeem) ? redeem : [redeem] }),
      ...(notice && { notices: [notice] }),
      ...(signInData && Object.keys(signInData).length > 0 && { data: signInData }),
    },
  }
  return { kind: 'shell', toShellModel: () => structuredClone(model) }
}

export const isShellSource = (value: unknown): value is ShellSource =>
  typeof value === 'object' && value !== null && (value as ShellSource).kind === 'shell' && typeof (value as ShellSource).toShellModel === 'function'
