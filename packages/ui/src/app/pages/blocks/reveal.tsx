import { useMutation } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { useReportReveal } from '../../state/page-state'
import { revealedName, scopeValue, type RevealProps } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import { useValueScope } from '../../dialogs/form-scope'
import { useRefreshPage } from '../use-layout-data'
import { CopyField } from '../../../account/copy-field'
import { CopyValue } from './copy-blocks'
import { useResourceClient } from '../../../data/api-provider'
import { cn } from '../../../lib/cn'
import { humanize } from '../../../live/naming'
import { Button } from '../../../primitives/button'
import { ConfirmSignIn } from '../../confirm-sign-in'
import { ErrorBanner } from '../../error-banner'
import { useAdminMeta } from '../../meta-gate'
import { text as appText } from '../../messages'
import { strongSignInMinutes } from '../../strong-sign-in'
import { sensitiveMark } from '../../session-recording/recording-options'
import { useLayoutRecord } from '../record-scope'
import { propsOf, type BlockProps } from './block-props'

const mask = '••••••••••'

/**
 * A secret of the record around it behind a button: pressing it asks the server for the field or computed reveal,
 * which audits it, or, when the server wants a recent strong sign-in first, asks the person to confirm it's them and
 * then asks again. It shows with Copy and Hide, held only while it shows: Hide, or leaving the page, drops it, and the
 * next press asks the server again.
 */
export const RevealBlock = ({ node, children, className }: BlockProps) => {
  const props = propsOf<RevealProps>(node)
  const record = useLayoutRecord()
  const { views } = useAdminMeta()
  const client = useResourceClient(record?.model.name ?? '')
  const name = revealedName(props)
  // What it reveals in words: the view's label for its field, else its name
  const named = (record && views[record.model.name]?.fields[name]?.label) ?? humanize(name)
  const label = typeof props.label === 'string' ? props.label : named
  // The secret is shown for the record it was revealed on only: another record around the block, such as the next
  // file's, shows its own as hidden
  const [revealed, setRevealed] = useState<{ of: string; value: string }>()
  const shown = revealed && record && revealed.of === `${record.model.name}/${record.key}` ? revealed.value : undefined
  // Whether it shows the secret, which `@reveal.<name>.shown` reads on the page
  useReportReveal(name, shown !== undefined)
  // The page reads again once it showed, so a line of when it was last revealed reads this reveal
  const refreshPage = useRefreshPage()
  // Nothing keeps the secret once the block hides it: the mutation's cache drops its answer as soon as it is unused
  const reveal = useMutation({
    mutationFn: async () => ({ of: `${record!.model.name}/${record!.key}`, value: await client.reveal(record!.model.name, record!.key, name) }),
    gcTime: 0,
    onSuccess: ({ of, value }) => {
      setRevealed({ of, value: value === null || value === undefined ? '' : String(value) })
      void refreshPage()
    },
  })
  const scope = useValueScope()
  const hidden = props.masked === undefined ? mask : fillText(props.masked, (path) => valueText(scopeValue(scope, path)))
  if (!record) return null
  const minutes = strongSignInMinutes(reveal.error)
  if (shown !== undefined)
    return (
      // Kept out of session recordings, as a sensitive field's value is
      <div {...sensitiveMark} className={cn('flex flex-col items-start gap-2 sm:flex-row sm:items-center', className)}>
        {/* In the app's words, the secret and a Copy button that says Copied or asks to select it */}
        {props.copy ? (
          <>
            <code className="break-all font-mono text-xs">{shown}</code>
            <CopyValue value={shown} {...(props.copy.label !== undefined && { label: props.copy.label })} {...(props.copy.copied !== undefined && { copiedText: props.copy.copied })} {...(props.copy.refused !== undefined && { refusedText: props.copy.refused })} />
          </>
        ) : (
          <CopyField value={shown} copyLabel={appText('copy', { label: named })} />
        )}
        {children}
        <Button size="sm" variant="ghost" onClick={() => (setRevealed(undefined), reveal.reset())}>
          <EyeOff className="size-3.5" aria-hidden />
          {props.hide ?? appText('hide', { label: named })}
        </Button>
      </div>
    )
  return (
    <div className={cn('flex flex-col items-start gap-2', className)}>
      <div className="flex flex-wrap items-center gap-2">
        {hidden !== "" && <span {...(props.masked === undefined && { "aria-hidden": true })} className="font-mono text-xs text-muted-foreground">{hidden}</span>}
        <Button size="sm" loading={reveal.isPending} {...(props.busy !== undefined && { busyLabel: props.busy })} onClick={() => reveal.mutate()}>
          {!reveal.isPending && <Eye className="size-3.5" aria-hidden />}
          {props.label === undefined ? appText('show', { label: named }) : label}
        </Button>
      </div>
      {minutes !== undefined ? (
        <ConfirmSignIn minutes={minutes} {...(props.stepUp?.title !== undefined && { title: props.stepUp.title })} {...(props.stepUp?.why !== undefined && { why: props.stepUp.why })} {...(props.stepUp?.words && { words: props.stepUp.words })} {...(props.stepUp?.look && { look: props.stepUp.look })} {...(props.stepUp?.resend && { resend: props.stepUp.resend })} {...(props.stepUp?.byEmail !== undefined && { byEmail: props.stepUp.byEmail })} onConfirmed={() => reveal.mutate()} />
      ) : reveal.error && props.failure === 'line' ? (
        // The server's words alone, as a line of its own
        <p role="alert" className="text-danger-text">{reveal.error instanceof Error ? reveal.error.message : appText('couldNotShow', { label: named })}</p>
      ) : (
        reveal.error && <ErrorBanner title={appText('couldNotShow', { label: named })} error={reveal.error} />
      )}
    </div>
  )
}
