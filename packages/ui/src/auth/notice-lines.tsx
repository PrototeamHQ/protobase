import { Fragment, type ReactNode } from 'react'
import { buttonClass } from '../primitives/button'
import { NoticeText } from './notice-text'

/** A sign-in notice as the page draws it: its text, the buttons under or beside it, and whether it sits in the top bar. */
export type NoticeLine = { text: string; links?: ReadonlyArray<{ label: string; href?: string; action?: string }>; place?: 'bar' }

/** Draws a notice's button that runs one of the shell's actions, by its name; such a button is left out without it. */
export type ActionButton = (action: string, label: string) => ReactNode

// A notice's buttons: an action of the shell's, or a link that opens in a new tab
const NoticeLinks = ({ links, actionButton }: { links: NoticeLine['links']; actionButton: ActionButton | undefined }) =>
  links &&
  links.length > 0 && (
    <span className="flex flex-wrap gap-2">
      {links.map((link) =>
        link.action !== undefined ? (
          <Fragment key={`action:${link.action}`}>{actionButton?.(link.action, link.label)}</Fragment>
        ) : (
          <a key={link.href} href={link.href} target="_blank" rel="noreferrer" className={buttonClass({ size: 'sm' })}>
            {link.label}
          </a>
        ),
      )}
    </span>
  )

/** The notices placed in a bar, across the top of the page, each with its buttons beside its text; nothing without one. */
export const NoticeBars = ({ notices, actionButton }: { notices: readonly NoticeLine[]; actionButton?: ActionButton }) => {
  const bars = notices.filter((line) => line.place === 'bar')
  if (bars.length === 0) return null
  return (
    <div className="w-full">
      {bars.map((line, index) => (
        <div key={index} role="note" className="flex flex-col gap-2 border-b bg-muted px-4 py-2 text-body sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <NoticeText text={line.text} />
          </div>
          <NoticeLinks links={line.links} actionButton={actionButton} />
        </div>
      ))}
    </div>
  )
}

/** The notices placed in the page's card, above what it asks, each with its buttons under its text. */
export const NoticeCards = ({ notices, actionButton }: { notices: readonly NoticeLine[]; actionButton?: ActionButton }) =>
  notices
    .filter((line) => line.place !== 'bar')
    .map((line, index) => (
      <div key={index} role="note" className="mb-4 flex flex-col gap-2 rounded-md bg-muted px-3 py-2 text-body">
        <NoticeText text={line.text} />
        <NoticeLinks links={line.links} actionButton={actionButton} />
      </div>
    ))
