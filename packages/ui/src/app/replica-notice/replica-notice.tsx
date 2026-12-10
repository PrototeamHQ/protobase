import { DatabaseZap } from 'lucide-react'
import { ShellBanner } from '../../app-shell/shell-banner'
import { formatDateTime } from '../../format'
import { useAdminMeta } from '../meta-gate'
import { text } from './messages'

/**
 * Across the top of the app while it runs on a read replica whose replication is disconnected or far behind: that the
 * data may be outdated, why, and how new its newest change is, when the server knows. On a replica its status region
 * stays mounted while the replication streams, so a screen reader announces the warning when the replication changes.
 */
export const ReplicaNotice = () => {
  const { replica } = useAdminMeta()
  if (!replica) return null
  const outdated = replica.replication !== 'streaming'
  return (
    <>
      <p role="status" className="sr-only">
        {outdated && text(replica.replication)}
      </p>
      {outdated && (
        <ShellBanner label={text('outdated')} icon={DatabaseZap}>
          <p className="min-w-64 flex-1 break-words">
            {text(replica.replication)}
            {replica.replayedAt && <> {text('newest', { at: formatDateTime(Date.parse(replica.replayedAt)) })}</>}
          </p>
        </ShellBanner>
      )}
    </>
  )
}
