import { framesIn } from '@protobase/layout'

/**
 * Where the app finds a frame element's page: its path on the app's origin and, as `protobase build` writes it, the
 * SHA-256 the app checks it by before drawing it. `protobase dev` builds each page as it is asked for, unchecked.
 */
export type MetaFrame = { src: string; sha256?: string }

/** The page `protobase dev` serves a frame's bundle at, built each time it is asked for. */
export const devFramePage = (name: string): MetaFrame => ({ src: `/frames/${name}.html` })

/**
 * The pages of the frames a caller's `/meta` draws, by name, and of no other: a server plugin's from `plugged`, else the
 * built ones from `built`, or in development those `protobase dev` serves.
 */
export const callerFrames = (shown: unknown, built: Readonly<Record<string, MetaFrame>> | undefined, plugged: Readonly<Record<string, MetaFrame>> = {}): Record<string, MetaFrame> =>
  Object.fromEntries(framesIn(shown).flatMap(({ name }) => {
    const page = plugged[name] ?? (built ? built[name] : devFramePage(name))
    return page ? [[name, page]] : []
  }))
