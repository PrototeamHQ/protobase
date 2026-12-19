import type { FocusPanelProps } from '@protobase/layout'
import type { AppAddress } from '@protobase/schema'
import { FocusPanel, FocusSlot } from '../../../../focus-page'
import { buttonClass } from '../../../../primitives/button'
import { AppLink, useAppAddress } from '../../../use-app-address'
import { propsOf, type BlockProps } from '../block-props'

// The record's address with the panel `name` open, or none open
const withPanel = (address: Extract<AppAddress, { kind: 'record' }>, name: string | undefined): AppAddress => {
  const { panel: _, ...rest } = address
  return name === undefined ? rest : { ...rest, panel: name }
}

/**
 * A panel beside the focus page's surface, open while the record's address names it (`?panel=<name>`), so it is a link
 * away and survives a reload; its X and Escape go to the address without it. `opener` puts that link in the bar, named
 * after its title. Below `md` it covers the screen.
 */
export const FocusPanelBlock = ({ node, children }: BlockProps) => {
  const { name, title, side = 'end', opener } = propsOf<FocusPanelProps>(node)
  const { address, go } = useAppAddress()
  if (address?.kind !== 'record') return null
  const open = address.panel === name
  return (
    <>
      {opener && (
        <FocusSlot zone={opener} thumb={opener === 'mode' || opener === 'primary'}>
          <AppLink to={withPanel(address, open ? undefined : name)} replace aria-current={open ? 'true' : undefined} className={buttonClass({ variant: 'ghost' })}>
            {title}
          </AppLink>
        </FocusSlot>
      )}
      {open && (
        <FocusPanel side={side} title={title} takesFocus onClose={() => go(withPanel(address, undefined), { replace: true })}>
          <div className="flex flex-col gap-4">{children}</div>
        </FocusPanel>
      )}
    </>
  )
}
