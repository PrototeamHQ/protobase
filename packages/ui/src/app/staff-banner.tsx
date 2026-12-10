import { useState } from 'react'
import { UserRoundCog } from 'lucide-react'
import { AuthError, type StaffSignIn } from '@protobase/client'
import { authMessage } from '../auth/auth-messages'
import { formatDateTime } from '../format'
import { ShellBanner } from '../app-shell/shell-banner'
import { Button } from '../primitives/button'
import { text as appText } from './messages'

export type StaffBannerProps = {
  signIn: StaffSignIn
  /** Ends the staff session; the browser is signed out. */
  onStop: () => Promise<void>
}

/** Across the top of the app while staff are signed in as someone: who, as whom, why, until when, and a way to stop. */
export const StaffBanner = ({ signIn, onStop }: StaffBannerProps) => {
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<string>()
  const stop = async () => {
    setStopping(true)
    setError(undefined)
    try {
      await onStop()
    } catch (failure) {
      if (!(failure instanceof AuthError)) throw failure
      setError(authMessage(failure))
      setStopping(false)
    }
  }
  return (
    <ShellBanner label={appText('staffSession')} icon={UserRoundCog}>
      <p className="min-w-64 flex-1 break-words">
        {appText.rich('staffSignedIn', { staff: <span className="font-semibold">{signIn.staffName ?? signIn.staff}</span>, user: <span className="font-semibold">{signIn.user}</span>, until: formatDateTime(Date.parse(signIn.expiresAt)), reason: signIn.reason })}
      </p>
      {error && (
        <p role="alert" className="text-body font-medium text-danger-text">
          {error}
        </p>
      )}
      <Button size="sm" loading={stopping} onClick={() => void stop()}>
        {appText('stopStaffSession')}
      </Button>
    </ShellBanner>
  )
}
