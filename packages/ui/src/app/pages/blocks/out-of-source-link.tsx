import type { KeyboardEvent, ReactNode } from 'react'
import { useToast } from '../../../toasts/toast-provider'
import { text } from '../messages'

/**
 * A link of a source's content that leads out of the source, drawn as the link it would be: pressing it says, as a
 * failing action does, that it is not available on the remote server, and goes nowhere. The text names neither the resource nor the
 * source, which the user does not see as apart from the app. It has no `href`, so opening it in a new tab cannot reach
 * the app's own resource or page of that name.
 */
export const OutOfSourceLink = ({ className, children, role = 'link', title }: { className: string; children: ReactNode; role?: 'link' | 'menuitem'; title?: string | undefined }) => {
  const toast = useToast()
  const refuse = () => toast.show({ state: 'error', title: text('notOnRemoteServer') })
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    refuse()
  }
  return (
    <a role={role} tabIndex={0} className={className} title={title} onClick={refuse} onKeyDown={onKeyDown}>
      {children}
    </a>
  )
}
