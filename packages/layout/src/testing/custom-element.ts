import { defineBlock, normalizeChildren } from '../create-node'
import type { ComponentReads, LayoutChildren } from '../node'

/**
 * For tests only: a custom element of `name`, as a frame element is one, with its `fallback` and `reads`, for the
 * checks, pruning and planning that treat any element that is no built-in block alike. Production code never imports it.
 */
export const customElement = <P extends object = Record<string, never>>(name: string, options: { fallback?: LayoutChildren; reads?: ComponentReads; plugin?: string } = {}) =>
  defineBlock<P & { children?: LayoutChildren }>(name, true, options.fallback === undefined ? undefined : normalizeChildren(options.fallback, `${name} fallback`), options.reads)
