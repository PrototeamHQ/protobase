import { blockSpecs } from './block-specs'
import { defineBlock, fragmentName, normalizeChildren } from './create-node'
import { frameBlockReads, frameReadsProblem, type FrameRead } from './frame-reads'
import { frameNeeds, frameSandboxFlags, type FrameHeight, type FrameNeeds, type FrameSandboxFlag, type FrameSpec } from './frame-spec'
import type { Block, LayoutChildren } from './node'

const frameName = /^[A-Z][A-Za-z0-9]*$/
const bundleFile = /\.[cm]?[jt]sx?$/
const functionName = /^[a-z][A-Za-z0-9_-]*$/

export type FrameOptions = {
  /**
   * The frame's entry module, relative to the file that declares it, such as `./system-map/main.tsx`: `protobase build`
   * bundles it with what it imports into one self-contained HTML page.
   */
  bundle: string
  /** What it needs around it; `page` by default. */
  needs?: FrameNeeds
  /** The records the host reads with the page and passes in, by name. */
  reads?: Record<string, FrameRead>
  /** The named actions it may ask the host to run. */
  actions?: string[]
  /** The API functions it may ask the host for a ticket from. */
  tickets?: string[]
  /** The API functions whose sockets it may connect to, with a ticket; it connects to nothing else. */
  sockets?: string[]
  /**
   * The `.live()` resources whose changes it hears as they happen, through the host: which record changed and how,
   * never its values, such as to show activity. Its reads follow their live updates without them.
   */
  changes?: string[]
  /** Sandbox flags it needs besides scripts, such as `allow-pointer-lock` for a remote console. */
  sandbox?: FrameSandboxFlag[]
  /** Whether it may show itself on the whole screen, such as a remote console's Full screen button. */
  fullscreen?: boolean
  /** How tall the host draws it; at least 240 pixels by default. */
  height?: Partial<FrameHeight>
  /** What a phone draws: the frame, or its fallback; the fallback by default for a frame that edits a field. */
  phone?: 'frame' | 'fallback'
  /**
   * What draws where the frame does not: on phones when `phone` says so, in a page's text form and for MCP, while it
   * sleeps out of view or past the page's limit of live frames, and when it fails to start.
   */
  fallback?: LayoutChildren
}

/** The props an element of a frame takes: its own, plain data as every block's are. */
export type FrameBlock<P> = Block<P> & { readonly frame: FrameSpec; readonly bundle: string }

const defaultHeight: FrameHeight = { min: 240 }

const listProblem = (name: string, values: unknown, valid: (value: string) => boolean, example: string) =>
  values !== undefined && (!Array.isArray(values) || !values.every((value) => typeof value === 'string' && valid(value))) ? `${name} must list names such as ${example}` : undefined

const heightOf = (height: Partial<FrameHeight> | undefined): FrameHeight | string => {
  const { min = defaultHeight.min, max } = height ?? {}
  if (!Number.isFinite(min) || min < 0) return 'height.min must be a number of pixels'
  if (max === undefined) return { min }
  if (typeof max === 'number' ? !Number.isFinite(max) || max < min : !/^\d+(\.\d+)?vh$/.test(max)) return "height.max must be a number of pixels at least height.min, or a share of the window such as '80vh'"
  return { min, max }
}

// Why the options cannot declare a frame, or its spec
const specOf = (options: FrameOptions): FrameSpec | string => {
  const needs = options.needs ?? 'page'
  if (!frameNeeds.includes(needs)) return `needs must be one of ${frameNeeds.join(', ')}`
  const reads = options.reads ?? {}
  const readsProblem = frameReadsProblem(reads)
  if (readsProblem) return readsProblem
  const problem =
    listProblem('actions', options.actions, (name) => name.trim() !== '', "['open_task']") ??
    listProblem('tickets', options.tickets, (name) => functionName.test(name), "['console_ticket']") ??
    listProblem('sockets', options.sockets, (name) => functionName.test(name), "['console']") ??
    listProblem('changes', options.changes, (name) => name.trim() !== '', "['tasks']") ??
    listProblem('sandbox', options.sandbox, (flag) => (frameSandboxFlags as readonly string[]).includes(flag), `['${frameSandboxFlags[0]}']`)
  if (problem) return problem
  if (options.fullscreen !== undefined && typeof options.fullscreen !== 'boolean') return 'fullscreen is true or false'
  if ((options.sockets?.length ?? 0) > 0 && (options.tickets?.length ?? 0) === 0) return 'sockets connect with a ticket: name the function that gives one in tickets'
  const height = heightOf(options.height)
  if (typeof height === 'string') return height
  const names = Object.keys(reads)
  return {
    needs,
    ...(names.length > 0 && { reads: names }),
    ...(options.actions?.length && { actions: options.actions }),
    ...(options.tickets?.length && { tickets: options.tickets }),
    ...(options.sockets?.length && { sockets: options.sockets }),
    ...(options.changes?.length && { changes: options.changes }),
    ...(options.sandbox?.length && { sandbox: options.sandbox }),
    ...(options.fullscreen && { fullscreen: true as const }),
    height,
    phone: options.phone ?? (needs === 'form' ? 'fallback' : 'frame'),
  }
}

/**
 * Declares a frame element: `<SystemMap />` draws the app's own bundle in a sandboxed frame with an opaque origin, for
 * a heavy interactive visual no built-in block draws. Its props are plain data as every block's; it gets data only
 * from the host, as the rows of its declared `reads` and the record or list around it, never with a token, and it
 * asks the host to run its declared `actions`, follow links and hand out tickets over the frame protocol
 * (`@protobase/frame`). It draws its `fallback` wherever it does not draw itself.
 */
export const frame = <P extends object = Record<string, never>>(name: string, options: FrameOptions): FrameBlock<P> => {
  if (!frameName.test(name)) throw new Error(`Frame name "${name}" must be PascalCase, such as SystemMap`)
  if (Object.hasOwn(blockSpecs, name) || name === fragmentName) throw new Error(`"${name}" is a built-in block; give the frame another name`)
  if (typeof options.bundle !== 'string' || !bundleFile.test(options.bundle)) throw new Error(`frame('${name}') bundle must name its entry module, such as './system-map/main.tsx'`)
  const spec = specOf(options)
  if (typeof spec === 'string') throw new Error(`frame('${name}') ${spec}`)
  const fallback = options.fallback === undefined ? undefined : normalizeChildren(options.fallback, `frame('${name}') fallback`)
  const reads = options.reads === undefined || Object.keys(options.reads).length === 0 ? undefined : options.reads
  const block = defineBlock<P>(name, true, fallback, reads && frameBlockReads(reads))
  return Object.assign(block, { frame: spec, bundle: options.bundle, ...(reads && { frameReads: reads }) })
}
