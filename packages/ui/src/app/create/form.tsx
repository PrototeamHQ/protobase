import { isValidElement, type FormEvent, type ReactNode, type Ref } from 'react'
import type { LayoutNode } from '@protobase/layout'
import type { PageWidth } from '@protobase/schema'
import { cn } from '../../lib/cn'
import { Button } from '../../primitives/button'
import { ErrorBanner } from '../error-banner'
import { text } from './messages'

export const FieldGrid = ({ columns = 1, className, children }: { columns?: 1 | 2; className?: string; children: ReactNode }) => (
  <div className={cn('grid grid-cols-1 gap-x-6 gap-y-5', columns === 2 && 'sm:grid-cols-2', className)}>{children}</div>
)

const hasSections = (node: LayoutNode | string): boolean =>
  typeof node !== 'string' && ((!node.custom && (node.type === 'Section' || node.type === 'Steps')) || node.children.some(hasSections))

// Work with the rendered children because consecutive inline nodes already share a paragraph.
// Sections (even conditional ones) and steps supply their own layout. Group the fields between them.
export const formSections = (children: ReactNode[], inStep = false) => {
  const sections: ReactNode[] = []
  let fields: ReactNode[] = []
  const flush = () => {
    if (!fields.length) return
    sections.push(<FieldGrid key={`fields-${sections.length}`} className={cn('py-6 empty:hidden', inStep && 'first:pt-0 last:pb-0')}>{fields}</FieldGrid>)
    fields = []
  }
  for (const child of children) {
    if (isValidElement<{ node?: LayoutNode }>(child) && child.props.node && hasSections(child.props.node)) {
      flush()
      sections.push(child)
    } else fields.push(child)
  }
  flush()
  return sections
}

export type FormProps = {
  /**
   * The heading, such as "New repair", when the form is the whole page, as the create form is: the heading and its
   * buttons on top. Without it, the form sits in a page with a heading of its own, a composed page's, and its buttons
   * follow the sections.
   */
  title?: string
  /** The line above the heading, such as the records' name. */
  eyebrow?: string
  /** How wide the whole-page form is: a centred column, the default, or the `full` width of the content pane. */
  width?: PageWidth
  /** The submit button's label, such as "Create repair". */
  submit: string
  /** The submit button spins and cannot be pressed again. */
  saving?: boolean
  /** The submit button cannot be pressed, while the answers are not complete. */
  disabled?: boolean
  /** A failure that belongs to no field, shown above the sections; an API error shows its messages and hints. */
  error?: unknown
  /** The failure's title. */
  errorTitle?: string
  onSubmit: () => void
  /** Shows Cancel beside the submit button. */
  onCancel?: () => void
  /** The form's sections (`Section`), drawn one under the other with a line between them. */
  children: ReactNode
  ref?: Ref<HTMLFormElement>
}

/** The frame of the app's forms: Cancel and the submit button, a failure that belongs to no field, and the sections. */
export const Form = ({ title, eyebrow, width, submit, saving, disabled, error, errorTitle = text('notSaved'), onSubmit, onCancel, children, ref }: FormProps) => {
  const buttons = (
    <div className="flex items-center gap-2">
      {onCancel && <Button className="max-sm:min-h-11" onClick={onCancel}>{text('cancel')}</Button>}
      <Button variant="primary" type="submit" className="max-sm:min-h-11 max-sm:flex-1" loading={saving} disabled={disabled}>
        {submit}
      </Button>
    </div>
  )
  const failure = error !== undefined && (
    <div className="mt-4">
      <ErrorBanner title={errorTitle} error={error} />
    </div>
  )
  const sections = <div className="divide-y divide-border">{children}</div>
  const send = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }
  if (title === undefined) {
    return (
      <form ref={ref} className="max-w-[760px]" noValidate onSubmit={send}>
        {failure}
        {sections}
        <footer className="border-t pt-6 sm:flex sm:justify-end">{buttons}</footer>
      </form>
    )
  }
  return (
    <form ref={ref} className="flex-1" noValidate onSubmit={send}>
      <div className={cn(width !== 'full' && 'mx-auto max-w-[760px]', 'px-4 py-6 md:px-10 md:py-8')}>
        <header className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
          <div>
            {eyebrow && <p className="text-xs text-muted-foreground">{eyebrow}</p>}
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h1>
          </div>
          {buttons}
        </header>
        {failure}
        {sections}
      </div>
    </form>
  )
}
