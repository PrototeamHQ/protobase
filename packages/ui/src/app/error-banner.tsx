import type { ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { isApiError } from '@protobase/client'
import { Button } from '../primitives/button'
import { text } from './messages'

type Detail = { message: string; hint?: string }

const describe = (error: unknown): Detail[] => {
  if (!isApiError(error)) return [{ message: error instanceof Error ? error.message : text('somethingWentWrong') }]
  const detailed = error.errors.map((entry) => ({ message: entry.message, hint: entry.hint }))
  return detailed.length > 0 ? detailed : [{ message: error.message }]
}

type ErrorBannerProps = { title?: string; onRetry?: () => void; /** Shown at its end, such as a link to the details. */ action?: ReactNode } & ({ error: unknown; messages?: never } | { messages: string[]; error?: never })

/**
 * What failed, as `error` words it, or as `messages` already worded, such as a form's errors in the app's texts, under
 * `title` when it has one. `onRetry` adds a **Try again** button that runs what failed once more.
 */
export const ErrorBanner = ({ error, messages, title, onRetry, action }: ErrorBannerProps) => (
  <div role="alert" className="flex gap-2.5 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-danger-text">
    <TriangleAlert className="mt-0.5 size-4 shrink-0" />
    <div className="min-w-0 flex-1">
      {title !== undefined && <p className="font-medium">{title}</p>}
      {(messages ? messages.map((message) => ({ message, hint: undefined })) : describe(error)).map((detail) => (
        <p key={detail.message} className="text-body">
          {detail.message}
          {detail.hint && <span className="text-muted-foreground"> {detail.hint}</span>}
        </p>
      ))}
    </div>
    {action}
    {onRetry && <Button size="sm" onClick={onRetry}>{text('tryAgain')}</Button>}
  </div>
)
