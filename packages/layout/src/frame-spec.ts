/**
 * One read a frame declares: records of `resource`, with its filter (AIP-160) and sort (AIP-132 entries), the fields
 * the frame draws and how many it reads at most, or with `all` every record it finds, page after page of the API's
 * largest. The host reads them with the page and passes the rows in; the frame itself never fetches.
 */
/**
 * One read of a frame. With `optional`, a caller who cannot read it, such as a role that sees only some of the
 * resources a map draws, still gets the frame, with this read empty; without it, such a caller gets the frame left out.
 */
export type FrameRead = { resource: string; filter?: string; sort?: string[]; fields?: string[]; limit?: number; all?: boolean; optional?: boolean }

/**
 * What a frame element needs around it: nothing (`page`), the record it sits in (`record`), the list a list display
 * draws (`list`), the value of the field it edits (`form`) or the file a viewer opens (`file`).
 */
export type FrameNeeds = 'page' | 'record' | 'list' | 'form' | 'file'

export const frameNeeds: readonly FrameNeeds[] = ['page', 'record', 'list', 'form', 'file']

/** The sandbox flags a frame may ask for besides `allow-scripts`, which every frame has. */
export type FrameSandboxFlag = 'allow-pointer-lock' | 'allow-downloads'

export const frameSandboxFlags: readonly FrameSandboxFlag[] = ['allow-pointer-lock', 'allow-downloads']

/**
 * How tall the host draws a frame: at least `min` CSS pixels, at most `max` pixels or a share of the window's height
 * (`'80vh'`), and in between as tall as the frame's page says it is.
 */
export type FrameHeight = { min: number; max?: number | `${number}vh` }

/**
 * A frame element's declaration as its element carries it, and `/meta` serves it: what the host gives the frame and
 * what it lets it ask for. Its drawing is the app's bundle, built by `protobase build` and named by the frame's name.
 */
export type FrameSpec = {
  needs: FrameNeeds
  /** The names of its declared reads, which the element's `reads` plan with the page. */
  reads?: string[]
  /** Those of its reads a caller who cannot read them gets empty, instead of the frame left out. */
  optional?: string[]
  /** The named actions it may ask the host to run, on the record around it or a row of its reads or list. */
  actions?: string[]
  /** The API functions it may ask the host for a ticket of the app's own from, which one of its `sockets` checks itself. */
  tickets?: string[]
  /** The API functions whose sockets it may connect to (`/api/functions/<name>`), with a ticket the framework or one of `tickets` gives. */
  sockets?: string[]
  /** The `.live()` resources whose changes the host passes on as they happen: which record changed and how, no values. */
  changes?: string[]
  sandbox?: FrameSandboxFlag[]
  /** It may show itself on the whole screen (`requestFullscreen()`), which its iframe then allows. */
  fullscreen?: true
  height: FrameHeight
  /** What a phone draws: the frame, laid out for a narrow screen, or its fallback. */
  phone: 'frame' | 'fallback'
}
