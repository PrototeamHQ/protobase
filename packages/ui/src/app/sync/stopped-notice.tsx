import { buttonClass } from '../../primitives/button'
import { ErrorBanner } from '../error-banner'
import { useAdminMeta } from '../meta-gate'
import { AppLink } from '../use-app-address'
import { text } from './messages'
import { stoppedText } from './stopped-text'
import { useStoppedSyncs } from './use-stopped-syncs'

/** The admins' list of what waits for a person in the syncs. */
const issues = 'sync_issues'

/** Above a resource's list: that its sync stopped and why, with a link to the details for who may see them. */
export const StoppedNotice = ({ resource }: { resource: string }) => {
  const meta = useAdminMeta()
  const stopped = useStoppedSyncs(meta).find((one) => one.resource === resource)
  if (!stopped) return null
  const details = meta.resources[issues] && <AppLink to={{ kind: 'list', resource: issues }} className={buttonClass({ size: 'sm' })}>{text('details')}</AppLink>
  return <ErrorBanner messages={[stoppedText(stopped, meta.resources)]} action={details} />
}
