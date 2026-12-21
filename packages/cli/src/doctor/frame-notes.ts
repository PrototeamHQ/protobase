import { framesIn, type FrameSpec } from '@protobase/layout'
import type { DoctorProject } from './project'

const listed = (label: string, names: readonly string[] | undefined) => (names && names.length > 0 ? [`${label} ${names.join(', ')}`] : [])

// What a frame may do beyond drawing, which a reviewer reads before its code
const powers = (spec: FrameSpec) => [...listed('reads', spec.reads), ...listed('actions', spec.actions), ...listed('tickets', spec.tickets), ...listed('sockets', spec.sockets), ...listed('changes', spec.changes), ...listed('sandbox', spec.sandbox), ...(spec.fullscreen ? ['full screen'] : [])]

/**
 * A line for each frame element the config draws, with what it needs, reads and may ask the host for, so a review
 * sees every place the app runs code of its own in the browser. Notes, which doctor does not count.
 */
export const frameNotes = ({ config }: DoctorProject) => {
  const seen = new Map<string, FrameSpec>()
  for (const { name, spec } of framesIn({ pages: config.pages, views: config.views })) if (!seen.has(name)) seen.set(name, spec)
  return [...seen].map(([name, spec]) => `  frame   ${name}: a frame of a ${spec.needs}${powers(spec).map((power) => `; ${power}`).join('')}\n`)
}
