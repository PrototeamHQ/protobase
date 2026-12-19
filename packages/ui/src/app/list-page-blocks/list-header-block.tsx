import { PageHeader } from '../../app-shell'
import type { BlockProps } from '../pages/blocks/block-props'
import { useListPage } from './list-page-context'

/** The list's title, the line under it, and the list's actions the caller may use; the display switch unless the page places its own. */
export const ListHeaderBlock = (_: BlockProps) => {
  const { heading, actions, placed, desktop } = useListPage()
  return (
    <PageHeader
      title={heading.title}
      subtitle={heading.subtitle}
      subtitleBelow
      actions={
        <>
          {!placed.has('DisplaySwitch') && actions.displaySwitch(!desktop)}
          {actions.reorder}
          {actions.saveSearch}
          {actions.import}
          {actions.export}
          {actions.create}
        </>
      }
    />
  )
}
