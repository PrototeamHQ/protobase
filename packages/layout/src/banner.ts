import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren, LayoutNode } from './node'

/** How a banner is coloured: news, a success, something to act on, or a problem. */
export type BannerTone = 'info' | 'success' | 'warning' | 'danger'

/**
 * A message across its place, coloured by `tone` (`info` by default), under its `title`, its children what it says.
 * With `param`, it is an address notice: shown only when the address it opens at holds that query parameter, with
 * `value` when given, such as `?checkout=done` on a payment's return, which it takes out of the address as it shows,
 * so a reload or a shared link does not show it again.
 */
export type BannerProps = Styled & {
  tone?: BannerTone
  title?: string | LayoutNode
  param?: string
  value?: string
  /**
   * A passing notice in the page's corner, as the app's toasts are, rather than across its place: a spinner while a
   * `Refresh` inside it reads again, a × to close it, and gone by itself `closesAfter` seconds (6 by default) after its
   * `Refresh`es end because their `until` held, or after it shows when it holds none; one whose `Refresh` ran out stays,
   * with its `ranOut`, such as advice to reload later.
   */
  corner?: boolean
  closesAfter?: number
  children?: LayoutChildren
}

export const Banner = defineBlock<BannerProps>('Banner', false)

/** Whether an address notice's query parameter is in `params`, with its `value` when it names one. */
export const noticeShown = ({ param, value }: Pick<BannerProps, 'param' | 'value'>, params: Readonly<Record<string, string>>) =>
  param === undefined || (Object.hasOwn(params, param) && (value === undefined || params[param] === value))
