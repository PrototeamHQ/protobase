import type { PageProps } from '@protobase/layout'
import { PageHeader } from '../../../app-shell'
import { cn } from '../../../lib/cn'
import { propsOf, type BlockProps } from './block-props'
import { Spinner } from '../../../primitives/spinner'
import { useAddressOrganization } from './address-organization'
import { ErrorBanner } from '../../error-banner'
import { text } from '../messages'

/**
 * A page: its header and what it holds. One that works in its address's organization draws once the session works in
 * it, says `notMember` in its place when the person is no member of it, and what went wrong when it could not find it.
 */
export const PageBlock = ({ node, children, slots, className }: BlockProps) => {
  const { title, description, width, organization } = propsOf<PageProps>(node)
  const found = useAddressOrganization(organization?.param)
  return (
    <div className={cn('flex-1', className)}>
      <div className={cn('flex flex-col gap-6 px-4 pb-16 pt-6 md:px-10 md:py-8', width !== 'full' && 'mx-auto max-w-[1200px]')}>
        <PageHeader title={title} subtitle={description} actions={found === 'ready' ? slots.actions : undefined} />
        {found === 'ready' && children}
        {found === 'finding' && <Spinner />}
        {found === 'notMember' && <p role="status" className="text-muted-foreground">{organization?.notMember}</p>}
        {typeof found === 'object' && <ErrorBanner title={text('organizationNotFound')} error={found.failed} onRetry={found.retry} />}
      </div>
    </div>
  )
}
