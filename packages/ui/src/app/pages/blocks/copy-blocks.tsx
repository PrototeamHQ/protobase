import { Check, Copy } from 'lucide-react'
import type { ButtonVariant, CodeBlockProps, CopyButtonProps } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import { scopeValue } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { Button } from '../../../primitives/button'
import { CodeBlock } from '../../../primitives/code-block'
import { Skeleton } from '../../../primitives/skeleton'
import { useCopy } from '../../../primitives/use-copy'
import { useValueScope } from '../../dialogs/form-scope'
import { text } from '../messages'
import { useScopedPathValue } from '../use-path-value'
import { propsOf, type BlockProps } from './block-props'

const shown = (value: unknown) => (value === undefined || value === null ? '' : String(value))

/**
 * A button that copies `value` and says so for a moment; where the browser refuses the clipboard, it shows the value
 * to select and copy by hand, and says so.
 */
export const CopyValue = ({ value, label, name, variant = 'secondary', copiedText, refusedText, className }: { value: string; label?: string; name?: string; variant?: ButtonVariant; copiedText?: string; refusedText?: string; className?: string }) => {
  const { copied, copy } = useCopy(value)
  return (
    <span className={cn('inline-flex flex-col items-start gap-1.5', className)}>
      <Button size="sm" variant={variant} onClick={copy} aria-live="polite" {...(name !== undefined && { 'aria-label': name })}>
        {copied === 'yes' ? <Check className="size-3.5 text-success" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        {copied === 'yes' ? (copiedText ?? text('copied')) : copied === 'refused' && refusedText !== undefined ? refusedText : (label ?? text('copy'))}
      </Button>
      {copied === 'refused' && refusedText === undefined && (
        <span role="alert" className="flex flex-col gap-1 text-xs font-medium text-danger-text">
          {text('copyRefused')}
          <code className="select-all break-all font-mono font-normal text-foreground">{value}</code>
        </span>
      )}
    </span>
  )
}

/** A text field in full in a code font that wraps its long lines, so the page scrolls rather than a box of its own, with Copy beside it. */
export const CodeBlockBlock = ({ node, className }: BlockProps) => {
  const { source, emptyText } = propsOf<CodeBlockProps>(node)
  const read = useScopedPathValue(source)
  if (read.state === 'missing') return null
  if (read.state === 'loading') return <Skeleton className={cn('h-16 w-full', className)} />
  const value = shown(read.value)
  if (value === '') return emptyText ? <p className={cn('text-sm text-muted-foreground', className)}>{emptyText}</p> : null
  return (
    <div className={cn('flex flex-col items-start gap-2 sm:flex-row', className)}>
      <div className="w-full min-w-0 sm:flex-1">
        <CodeBlock>{value}</CodeBlock>
      </div>
      <CopyValue value={value} />
    </div>
  )
}

/** A button that copies the field `source` of the record around it, or the text `value` with its slots filled; nothing while it has none. */
export const CopyButtonBlock = ({ node, className }: BlockProps) => {
  const { source, value, label, name, variant, copied: copiedText, refused: refusedText } = propsOf<CopyButtonProps>(node)
  const scope = useValueScope()
  const read = useScopedPathValue(source ?? '')
  const copied = source === undefined ? fillText(value ?? '', (path) => valueText(scopeValue(scope, path))) : read.state === 'missing' || read.state === 'loading' ? '' : shown(read.value)
  if (copied === '') return null
  return <CopyValue value={copied} {...(typeof label === 'string' && { label })} {...(name !== undefined && { name })} {...(variant !== undefined && { variant })} {...(copiedText !== undefined && { copiedText })} {...(refusedText !== undefined && { refusedText })} className={className} />
}
