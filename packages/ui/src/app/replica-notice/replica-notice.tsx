import { DatabaseZap } from 'lucide-react'
import { ShellBanner } from '../../app-shell/shell-banner'
import { formatDateTime } from '../../format'
import { useAdminMeta } from '../meta-gate'
import { text } from './messages'

/**
 * Across the top of the app while it runs on a read replica whose replication is disconnected or far behind: that the
 * data may be outdated, why, and how new its newest change is, when the server knows.
 */
export const ReplicaNotice = () => {
  const { replica } = useAdminMeta()
  if (!replica || replica.replication === 'streaming') return null
  return (
    <ShellBanner label={text('outdated')} icon={DatabaseZap}>
      <p className="min-w-64 flex-1 break-words">
        {text(replica.replication)}
        {replica.replayedAt && <> {text('newest', { at: formatDateTime(Date.parse(replica.replayedAt)) })}</>}
      </p>
    </ShellBanner>
  )
}
