import { isFrameNode } from './frame-node'
import type { FrameSpec } from './frame-spec'
import { isLayoutNode } from './node'

/** A frame element found in the config: its name, its spec and where it sits, as a path of keys. */
export type FoundFrame = { name: string; spec: FrameSpec; at: string }

/**
 * Every frame element anywhere in `value`, such as the pages and views of an app's config, in any slot that holds
 * elements: a page's tree, a record's layout, a list display, a field's editor or a file viewer.
 */
export const framesIn = (value: unknown, at = ''): FoundFrame[] => {
  if (Array.isArray(value)) return value.flatMap((item, index) => framesIn(item, `${at}/${index}`))
  if (typeof value !== 'object' || value === null) return []
  const own = isLayoutNode(value) && isFrameNode(value) ? [{ name: value.type, spec: value.frame, at: at || '/' }] : []
  return [...own, ...Object.entries(value).flatMap(([key, item]) => (key === 'frame' && own.length > 0 ? [] : framesIn(item, `${at}/${key}`)))]
}

/** What is wrong with the frames found: two frames of one name that declare different specs. */
export const frameConflicts = (found: readonly FoundFrame[]): string[] => {
  const first = new Map<string, FoundFrame>()
  return found.flatMap((frame) => {
    const seen = first.get(frame.name)
    if (!seen) {
      first.set(frame.name, frame)
      return []
    }
    return JSON.stringify(seen.spec) === JSON.stringify(frame.spec) ? [] : [`frame "${frame.name}" at ${frame.at} is declared otherwise than at ${seen.at}; give one frame one name`]
  })
}
