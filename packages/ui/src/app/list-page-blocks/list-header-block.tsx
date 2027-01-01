import type { BlockProps } from '../pages/blocks/block-props'
import { ListActionButton } from '../list-action-button'
import { ListHeading } from '../list-heading'
import { FiltersButton } from './filters-button'
import { FittingActions } from './fitting-actions'
import { useListPage } from './list-page-context'

/**
 * The list's title, the line under it, and the list's actions the caller may use; the display switch unless the page
 * places its own. Where a phone's top bar shows the title, the actions take its place, the page's Filters button with them.
 */
export const ListHeaderBlock = (_: BlockProps) => {
  const { heading, actions, create, displaySwitch, placed, desktop, filtersInHeader } = useListPage()
  const ownSwitch = !placed.has('DisplaySwitch')
  return (
    <ListHeading
      title={heading.title}
      subtitle={heading.subtitle}
      actions={
        <>
          {ownSwitch && displaySwitch({ menu: !desktop })}
          {[...actions, ...(create ? [create] : [])].map((action) => <ListActionButton key={action.name} action={action} iconOnly={!desktop && action.iconOnPhone} />)}
        </>
      }
      barActions={
        <>
          {ownSwitch && displaySwitch({ menu: true, touch: true })}
          {filtersInHeader && <FiltersButton compact />}
          {actions.length > 0 && <FittingActions actions={actions} />}
          {create && (
            <div className="ml-auto flex">
              <ListActionButton action={create} iconOnly touch />
            </div>
          )}
        </>
      }
    />
  )
}
