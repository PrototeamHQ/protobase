import type { KeyboardEvent } from 'react'
import type { AppAddress } from '@protobase/schema'
import { cn } from '../lib/cn'
import { AppLink } from '../app/use-app-address'
import { segmentedClass } from '../primitives/segmented'
import { underlineTabsClass } from '../primitives/underline-tabs'
import { text } from './messages'

// The tab the arrow keys, Home and End move to from the focused one, wrapping at either end
const movedTo = (key: string, at: number, count: number) => {
  if (key === 'ArrowRight') return (at + 1) % count
  if (key === 'ArrowLeft') return (at - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return undefined
}

// The arrow keys move through the tabs and open the one they reach, as a tablist's do; Tab leaves for the shown tab's panel
const moveThrough = (event: KeyboardEvent<HTMLElement>) => {
  const tabs = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('[role="tab"]')]
  const at = tabs.findIndex((tab) => tab === document.activeElement)
  if (at === -1) return
  const next = movedTo(event.key, at, tabs.length)
  if (next === undefined) return
  event.preventDefault()
  tabs[next]?.focus()
  tabs[next]?.click()
}

/** The id of one tab, which names the panel `RecordTabs`' `panel` id holds. */
export const recordTabId = (panel: string, index: number) => `${panel}-tab-${index}`

/**
 * The record page's tabs, a tablist of links whose addresses show each; the shown one is the current page and the
 * arrow keys move through them. `strip` draws them as pills in a box, the default, or as words over a rule right under
 * them, as a composed page's tabs are. `panel` is the id of the shown tab's panel.
 */
export const RecordTabs = ({ tabs, strip = 'pills', panel }: { tabs: Array<{ title: string; to: AppAddress; current: boolean }>; strip?: 'pills' | 'underline'; panel: string }) => (
  // One line of tabs scrolls sideways on a narrow screen, which the page cannot do for it
  <nav aria-label={text('tabs')} className={cn('overflow-x-auto', strip === 'pills' && 'py-6')}>
    <span role="tablist" onKeyDown={moveThrough} className={strip === 'underline' ? underlineTabsClass.strip : segmentedClass.group('md')}>
      {tabs.map((tab, index) => (
        <AppLink
          key={tab.title}
          id={recordTabId(panel, index)}
          to={tab.to}
          replace
          role="tab"
          aria-selected={tab.current}
          aria-controls={tab.current ? panel : undefined}
          tabIndex={tab.current ? 0 : -1}
          aria-current={tab.current ? 'page' : undefined}
          className={strip === 'underline' ? underlineTabsClass.tab(tab.current) : cn(segmentedClass.option(tab.current, 'md'), 'whitespace-nowrap')}
        >
          {tab.title}
        </AppLink>
      ))}
    </span>
  </nav>
)
