import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import type { BannerProps, BannerTone } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { useAddressNotice } from '../../use-address-notice'
import { propsOf, type BlockProps } from './block-props'

const tones: Record<BannerTone, { box: string; icon: typeof Info }> = {
  info: { box: 'border-primary-border bg-primary-soft text-primary-text', icon: Info },
  success: { box: 'border-success/30 bg-success-soft text-success-text', icon: CircleCheck },
  warning: { box: 'border-warning/40 bg-warning-soft text-warning-text', icon: TriangleAlert },
  danger: { box: 'border-danger/30 bg-danger-soft text-danger-text', icon: CircleAlert },
}

/**
 * A message across its place, coloured and marked by its tone, its title over what it says. A `danger` or `warning`
 * banner is an alert a screen reader announces, the others a status. With `param`, it is an address notice, shown only
 * when the page opened at that query parameter, which it takes out of the address (`useAddressNotice`).
 */
export const BannerBlock = ({ node, children, className }: BlockProps) => {
  const { tone = 'info', title, param, value } = propsOf<BannerProps>(node)
  const shown = useAddressNotice(param, value)
  if (!shown) return null
  const { box, icon: Icon } = tones[tone]
  return (
    <section role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'} className={cn('flex gap-2.5 rounded-lg border px-3 py-2 text-sm', box, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-col gap-1">
        {title && <p className="font-medium">{String(title)}</p>}
        {children}
      </div>
    </section>
  )
}
