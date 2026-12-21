import { defineBlock, type ComponentReads, type LayoutChild } from '@protobase/layout'

/**
 * For tests outside @protobase/layout: a custom element of `name`, as a frame element is one, with its `fallback` and
 * `reads`, for the checks, pruning and planning that treat any element that is no built-in block alike.
 */
export const customElement = <P extends object = Record<string, never>>(name: string, options: { fallback?: LayoutChild[]; reads?: ComponentReads } = {}) =>
  defineBlock<P & { children?: LayoutChild | LayoutChild[] }>(name, true, options.fallback, options.reads)
