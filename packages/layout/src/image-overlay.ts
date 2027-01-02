import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChild, LayoutChildren, LayoutNode } from './node'
import { mapTree, walkTree } from './walk'

// Fields on a picture of what they are about. A place on it is a share of
// the picture, so it stays at its spot however large the picture is drawn.

/**
 * A picture with a `Pin` at each spot something is asked or shown. Where the picture is wide enough, each pin's children
 * sit on it. Where it is narrow, such as on a phone, a pin is a number that opens its children over the page, with that
 * part of the picture enlarged; `narrow: 'inline'` keeps them on the picture there too, for one or two fields on a
 * simple picture. `src` is an `https:` URL or a path on the app's own origin, and `alt` says what the picture shows.
 */
export type ImageOverlayProps = Styled & { src: string; alt: string; narrow?: 'pins' | 'inline'; children?: LayoutChildren }

/**
 * A spot on the picture of the `ImageOverlay` around it: `x` and `y` are its middle, from 0 at the left or the top to 1
 * at the right or the bottom, where it moves inward to stay on the picture, and `width` the share of the picture's width
 * its children take, which is never less than a field needs. `label` names it where it is a number, and over what it
 * opens.
 */
export type PinProps = { x: number; y: number; width: number; label: string | LayoutNode; children?: LayoutChildren }

export const ImageOverlay = defineBlock<ImageOverlayProps>('ImageOverlay', false)
export const Pin = defineBlock<PinProps>('Pin', false)

const isOf = (node: LayoutNode, type: string) => !node.custom && node.type === type

/** The pins of an `ImageOverlay`, in order, also those a `Show` may hide. */
export const pinsOf = (overlay: LayoutNode): LayoutNode[] => {
  const pins: LayoutNode[] = []
  walkTree(overlay, (node) => void (isOf(node, 'Pin') && pins.push(node)))
  return pins
}

// What may stand between a picture and its pins: conditions on which of them show
const wrappers: ReadonlySet<string> = new Set(['Show', 'Switch', 'Match', 'Fragment'])

// What an element puts on the picture: its children, or the `fallback` of a `Show` or `Switch` in their place
const drawnBy = ({ children, props: { fallback = [] } }: LayoutNode) => [...children, ...(Array.isArray(fallback) ? fallback : [fallback])] as LayoutChild[]

// Anything else on a picture has no place on it
const strayProblems = (parent: LayoutNode, path: string): string[] =>
  drawnBy(parent).flatMap((child) => {
    if (typeof child === 'string') return child.trim() === '' ? [] : [`${path}: <ImageOverlay> holds <Pin>s, not text; put it in one`]
    if (isOf(child, 'Pin')) return []
    return !child.custom && wrappers.has(child.type) ? strayProblems(child, path) : [`${path}: <ImageOverlay> holds <Pin>s; put <${child.type}> in one`]
  })

/** Problems of where the pins of a tree sit: each on a picture, which holds nothing else, and a picture in no pin. */
export const overlayProblems = (tree: LayoutNode): string[] => {
  const problems: string[] = []
  // By where it stands, as one pin may be used in several places: what is left without the pictures is on none
  const besides = mapTree(tree, (node) => (isOf(node, 'ImageOverlay') ? null : node))
  if (besides) walkTree(besides, (node, { path }) => void (isOf(node, 'Pin') && problems.push(`${path}: <Pin> is a spot on a picture; put it in an <ImageOverlay>`)))
  walkTree(tree, (node, { path }) => {
    if (isOf(node, 'ImageOverlay')) problems.push(...strayProblems(node, path))
    if (!isOf(node, 'Pin')) return
    walkTree(node, (inner) => void (inner !== node && (isOf(inner, 'Pin') || isOf(inner, 'ImageOverlay')) && problems.push(`${path}: <Pin> holds no <${inner.type}>`)))
  })
  return problems
}
