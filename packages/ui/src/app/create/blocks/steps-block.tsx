import { useEffect } from 'react'
import { walkTree, type LayoutNode, type StepProps } from '@protobase/layout'
import type { AppAddress } from '@protobase/schema'
import { cn } from '../../../lib/cn'
import { buttonClass } from '../../../primitives/button'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { AppLink, useAppAddress } from '../../use-app-address'
import { useCreateSession } from '../create-session'
import { useRecordForm } from '../record-form'
import { text } from '../messages'

type ShownStep = { name: string; label: string; fields: ReadonlySet<string> }

const isStep = (child: LayoutNode | string): child is LayoutNode => typeof child !== 'string' && !child.custom && child.type === 'Step'

// Each step with the fields it asks for, so a step that holds a refused one is marked
const stepsOf = (node: LayoutNode): ShownStep[] =>
  node.children.filter(isStep).map((step) => {
    const fields = new Set<string>()
    walkTree(step, (inner) => {
      if (!inner.custom && inner.type === 'FieldInput') fields.add(String(inner.props.source))
      // How many it makes is refused under its input, which the step holds as it does a field
      if (!inner.custom && inner.type === 'CreateCount') fields.add(String(inner.props.name))
    })
    const { name, label } = propsOf<StepProps>(step)
    return { name, label: typeof label === 'string' ? label : name, fields }
  })

/**
 * The create form in steps: the list of steps, each a link to its own address, the shown step alone, every other one
 * drawn hidden, and links to the step before and after it. What was typed stays as the person moves between steps; Create sends every step's fields,
 * and a create the server turns down opens the first step that holds a field to put right. On a phone the list is a
 * line saying which step of how many this is.
 */
export const StepsBlock = ({ node, children, className }: BlockProps) => {
  const session = useCreateSession()
  const form = useRecordForm()
  const { address, go } = useAppAddress()
  const steps = stepsOf(node)
  const named = address?.kind === 'create' ? address.step : undefined
  const index = named === undefined ? 0 : steps.findIndex((step) => step.name === named)
  const at = (position: number): AppAddress => ({ kind: 'create', resource: session?.resource ?? '', ...(session?.values && { values: session.values }), ...(position > 0 && { step: steps[position]!.name }) })
  const refused = (step: ShownStep) => [...step.fields].some((name) => form?.refused.has(name))
  const firstRefused = steps.findIndex(refused)
  // A turned-down create moves to the first step that holds a field to put right, unless the shown one holds one; only a
  // press moves, as putting one field right leaves the person where they type
  useEffect(() => {
    if (firstRefused === -1 || (index !== -1 && refused(steps[index]!))) return
    go(at(firstRefused), { replace: true })
  }, [form?.refusals])
  if (!session) return <Problem>{text('outsideCreate', { type: 'Steps' })}</Problem>
  const shown = index === -1 ? undefined : steps[index]
  return (
    <div className={cn('flex flex-col gap-6 py-6', className)}>
      <nav aria-label={text('steps')}>
        <p className="text-muted-foreground sm:hidden">{shown ? text('stepOf', { number: index + 1, count: steps.length, label: shown.label }) : ''}</p>
        <ol className="hidden flex-wrap gap-x-6 gap-y-2 sm:flex">
          {steps.map((step, position) => (
            <li key={step.name}>
              <AppLink
                to={at(position)}
                replace
                aria-current={step === shown ? 'step' : undefined}
                className={cn('inline-flex items-center gap-2 font-medium transition-colors', step === shown ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}
              >
                <span className={cn('inline-flex size-6 items-center justify-center rounded-full border text-xs tabular-nums', step === shown ? 'border-foreground' : 'border-border-strong')}>{position + 1}</span>
                {step.label}
                {refused(step) && <span className="size-2 rounded-full bg-danger" aria-label={text('stepRefused')} />}
              </AppLink>
            </li>
          ))}
        </ol>
      </nav>
      {/* Every step stays drawn and only the shown one shows, so what each asks, such as a field it requires or a
          count, holds whichever step Create is pressed on */}
      {!shown && <Problem>{text('noStep', { name: named ?? '' })}</Problem>}
      {steps.map((step, position) => (
        <div key={step.name} hidden={position !== index} className={position === index ? 'contents' : undefined}>
          {children[position]}
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        {index > 0 ? (
          <AppLink to={at(index - 1)} replace className={cn(buttonClass(), 'max-sm:min-h-11')}>
            {text('back')}
          </AppLink>
        ) : (
          <span />
        )}
        {index !== -1 && index < steps.length - 1 && (
          <AppLink to={at(index + 1)} replace className={cn(buttonClass(), 'max-sm:min-h-11')}>
            {text('next')}
          </AppLink>
        )}
      </div>
    </div>
  )
}

/** One step's fields and text, one under the other, as the form's sections are. */
export const StepBlock = ({ children }: BlockProps) => <div className="divide-y divide-border">{children}</div>
