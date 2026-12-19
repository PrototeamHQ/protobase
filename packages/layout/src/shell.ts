import type { ActionModel } from '@protobase/schema'
import { viewActions, type ViewActions } from '@protobase/schema/internal'
import { structureProblems } from './check-structure'
import type { LayoutNode } from './node'

// The app's shell around its pages: trees in the top bar and in a banner below it, actions of the app itself in the top
// bar, and what the sign-in page offers. The app's config module exports one `shell(...)` and each server plugin may add
// one; the server joins them in that order, checks them as it starts and prunes them per caller in `/meta`.

/** A line above the sign-in form, with `https:` links as buttons under it that open in a new tab, such as "This is a demo: sign in with the account filled in." */
export type SignInNotice = { text: string; links?: Array<{ label: string; href: string }> }

/** What the sign-in form comes filled in with, such as a demo app's shared account. What someone types replaces it. */
export type SignInPrefill = { email?: string; password?: string }

/**
 * A one-time code in the address that signs someone in, such as `?access=<code>`: before sign-in the page takes `param`
 * out of the address and posts `{ code, path }` to the API function `function`, then goes where its `{ url }` answer
 * says, an `https:` URL or a path of the app. Only the page spends it, never a link preview. Someone signed in has
 * nothing to trade: the page only takes the code out of the address.
 */
export type SignInRedeem = { param: string; function: string }

/** The sign-in page's options: its form filled in, codes in the address redeemed, and notices above it. */
export type SignInOptions = { prefill?: SignInPrefill; redeem?: SignInRedeem[]; notices?: SignInNotice[] }

/**
 * A read of the shell: the answer of `GET /api/functions/<function>` with `query`, read as each page of the app opens,
 * as the reader. Conditions and slots of the shell's trees and actions read it as `@data.<name>.<key>`, in the browser,
 * as it is an answer of the moment and no fact of the session.
 */
export type ShellRead = { function: string; query?: Record<string, string | number | boolean> }

/** The shell as one `shell(...)` declares it, and as the server joins them. */
export type ShellModel = {
  /** Trees drawn at the end of the top bar, before its built-in buttons. */
  topBar: LayoutNode[]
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
  banner?: LayoutNode
  actions?: (a: ShellActions) => ActionModel[]
  data?: Record<string, ShellRead>
  signIn?: { prefill?: SignInPrefill; redeem?: SignInRedeem | SignInRedeem[]; notice?: SignInNotice }
}

export type ShellSource = { readonly kind: 'shell'; toShellModel(): ShellModel }

const shellActions: ShellActions = { link: viewActions.link, flow: viewActions.flow }

const treeProblems = (slot: string, tree: LayoutNode | undefined) => (tree ? structureProblems(tree, undefined, { slot: true }).map((problem) => `${slot}: ${problem}`) : [])

const readName = /^[a-z][a-z0-9_]*$/

// A read's name is what `@data.<name>` takes, and its query is the same for every page, as nothing is around the shell
const readProblems = (data: Record<string, ShellRead>) =>
  Object.entries(data).flatMap(([name, read]) => [
    ...(readName.test(name) ? [] : [`data: "${name}" is no read's name, which is lowercase words joined by _, such as billing`]),
    ...Object.entries(read.query ?? {}).flatMap(([key, value]) => (typeof value === 'string' && value.includes('{{') ? [`data "${name}": query "${key}" takes no {{…}}, as nothing is around the shell to fill it`] : [])),
  ])

/**
 * The app's shell: `topBar` and `banner` trees, which read what a page's tree reads outside a record, conditions on the
 * reader such as `@session.guest = true`, and the shell's `data` reads as `@data.<name>`; `actions`, links and flows of
 * the app itself in the top bar, whose `when` reads the reader, decided on the server, or the shell's reads, decided in
 * the browser; `data`, function reads of the shell; and `signIn`, the sign-in page's options. Checks the trees' structure
 * right away; what they name is checked against the app when the server starts.
 */
export const shell = (options: ShellOptions): ShellSource => {
  const problems = [...treeProblems('topBar', options.topBar), ...treeProblems('banner', options.banner), ...readProblems(options.data ?? {})]
  if (problems.length > 0) throw new Error(`The shell is not a valid layout:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  const { prefill, redeem, notice } = options.signIn ?? {}
  const model: ShellModel = {
    topBar: options.topBar ? [options.topBar] : [],
    banner: options.banner ? [options.banner] : [],
    actions: options.actions?.(shellActions) ?? [],
    data: options.data ?? {},
    signIn: {
      ...(prefill && { prefill }),
      ...(redeem && { redeem: Array.isArray(redeem) ? redeem : [redeem] }),
      ...(notice && { notices: [notice] }),
    },
  }
  return { kind: 'shell', toShellModel: () => structuredClone(model) }
}

export const isShellSource = (value: unknown): value is ShellSource =>
  typeof value === 'object' && value !== null && (value as ShellSource).kind === 'shell' && typeof (value as ShellSource).toShellModel === 'function'
