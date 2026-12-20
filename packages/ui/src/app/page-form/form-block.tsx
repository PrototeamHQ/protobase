import { createContext, useContext, useId, useState } from 'react'
import { countedText, formAnswerName, isLayoutNode, scopeValue, type AnsweredProps, type FormProps, type LayoutNode } from '@protobase/layout'
import type { AppAddress } from '@protobase/schema'
import { flowBody } from '@protobase/schema/internal'
import { Button } from '../../primitives/button'
import { useClient } from '../../data/api-provider'
import { useAdminMeta } from '../meta-gate'
import { MadeLinks } from '../create/made-links'
import { recordKey } from '../../live/model-helpers'
import { FormErrors } from '../dialogs/errors-block'
import { failureErrors } from '../dialogs/form-errors'
import { FlowFormProvider, useFlowForm, type FlowFormHandle } from '../dialogs/flow-form'
import { useFlowGo } from '../dialogs/flow-go'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { usePageParamValues, usePageParamsIfAny } from '../pages/page-params'
import { givenAnswers, KeepAnswers } from './kept-answers'
import { FormChecks } from './form-checks'
import { withoutSecrets } from '../dialogs/flow-form'
import { secretInputNames } from '@protobase/layout'
import { RecordScope, useScopeStack, valueScopeOf } from '../pages/record-scope'
import { useRefreshResource } from '../pages/use-layout-data'

// The form whose answer an `Answered` inside it shows
const AnsweringForm = createContext<LayoutNode | undefined>(undefined)
const useAnsweringForm = () => useContext(AnsweringForm)

const DefaultErrors = () => (useFlowForm()?.errorsPlaced ? null : <FormErrors />)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** What a sent form shows: the records it made, when it made some. */
type Sent = { made: ReadonlyArray<Record<string, unknown>> }

/**
 * A page's form (`<Form>`): a dialog's inputs where it sits, and its submit button. It sends its body, filled from the
 * record around it, the page's parameters and the inputs as they are then, to its function, or as the fields of the
 * records it creates, one for each item of `each`; a failure shows under the inputs it names. Then it goes where `go`
 * says, or shows its `Answered` part in place of the inputs, reading the answer as `@data.<answer>`, with a link to each
 * record made.
 */
export const FormBlock = ({ node, children, className }: BlockProps) => {
  const { submit, call, body, create, each, go, newTab, keepAnswers, oneByOne, errorTitle, openMade, waitsForAnswers, validate, madeWith } = propsOf<FormProps>(node)
  const { resources, views } = useAdminMeta()
  const client = useClient()
  const stack = useScopeStack()
  const params = usePageParamValues()
  // Where a form that keeps its answers holds them, and starts from
  const route = usePageParamsIfAny()
  const keeps = keepAnswers === true && route !== undefined
  const [given] = useState(() => (keeps ? givenAnswers(node, route.given) : undefined))
  const goTo = useFlowGo()
  const refresh = useRefreshResource()
  const formId = useId()
  const [running, setRunning] = useState(false)
  const [sent, setSent] = useState<Sent>()
  // What its checks find wrong, which holds its button, and whether it was pressed, after which every problem shows
  const [problems, setProblems] = useState(0)
  const [pressed, setPressed] = useState(false)
  // The records a form that makes them one by one made before one was refused
  const [partly, setPartly] = useState<ReadonlyArray<Record<string, unknown>>>([])
  const name = formAnswerName(node)
  const secrets = new Set(secretInputNames(node))
  const target = create === undefined ? undefined : resources[String(create)]
  // How many records it makes: one for each item of `each`, which its button may say
  const eachCount = (values: Readonly<Record<string, unknown>>) => (each === undefined ? 1 : Array.isArray(values[String(each)]) ? (values[String(each)] as unknown[]).length : 0)
  // The part it shows once sent sits directly in it, as its check makes sure
  const answeredAt = node.children.findIndex((child) => isLayoutNode(child) && !child.custom && child.type === 'Answered')

  const send = async (form: FlowFormHandle) => {
    const scope = (formValues: Record<string, unknown>, data: Record<string, unknown>) => ({ ...valueScopeOf(stack), params, form: formValues, data })
    const filled = (formValues: Record<string, unknown>) => flowBody(isObject(body) ? body : formValues, (path) => scopeValue(scope(formValues, form.data), path))
    if (call !== undefined) {
      const answer = await client.invoke<unknown>(String(call), { method: 'POST', body: filled({ ...form.values }) })
      return { answer, made: [] }
    }
    const resource = String(create)
    // One record for each item of `each`, its slot reading that item, all in one transaction
    const items = each === undefined ? [undefined] : Array.isArray(form.values[String(each)]) ? (form.values[String(each)] as unknown[]) : []
    const bodies = items.map((item) => filled(each === undefined ? { ...form.values } : { ...form.values, [String(each)]: item }))
    const made = oneByOne === true ? await oneAfterAnother(resource, bodies) : bodies.length === 1
        ? [(await client.create(resource, bodies[0]!)).record]
        : (await client.batchWrite(bodies.map((data) => ({ op: 'create' as const, resource, data })))).results.flatMap((result) => (result.op === 'create' ? [result.record] : []))
    void refresh(resource)
    return { answer: made.length === 1 ? made[0] : made, made }
  }

  // Each record on its own, so those made stay when a later one is refused, which then fails the form with them
  const oneAfterAnother = async (resource: string, bodies: Record<string, unknown>[]) => {
    const made: Record<string, unknown>[] = []
    setPartly([])
    for (const data of bodies) {
      try {
        made.push((await client.create(resource, data)).record)
      } catch (error) {
        setPartly(made)
        if (made.length > 0) void refresh(resource)
        throw error
      }
    }
    return made
  }

  return (
    <AnsweringForm.Provider value={node}>
    <FlowFormProvider tree={node} {...(given && { given })} {...(typeof errorTitle === 'string' && { errorTitle })}>
      {(form) => {
        const onSubmit = async () => {
          setPressed(true)
          if (form.busy || !form.check() || problems > 0) return
          setRunning(true)
          const done = await send(form).then(
            (outcome) => outcome,
            (error: unknown) => {
              form.fail(failureErrors(error))
              return undefined
            },
          )
          setRunning(false)
          if (!done) return
          if (openMade === true && target) return goTo({ go: done.made.length === 1 ? { kind: 'record', resource: target.name, key: recordKey(target, done.made[0]!) } : { kind: 'list', resource: target.name } }, () => undefined)
          if (go !== undefined) return goTo({ go: go as string | AppAddress, ...(newTab === true && { newTab: true }) }, (path) => scopeValue({ ...valueScopeOf(stack), params, form: form.values, data: { ...form.data, [name]: done.answer } }, path))
          form.answer(name, done.answer)
          setSent({ made: done.made })
        }
        if (sent) {
          return (
            <div className={className ?? 'flex flex-col gap-4'}>
              {answeredAt >= 0 && children[answeredAt]}
              {target && sent.made.length > 0 && <MadeLinks model={target} view={views[target.name]} records={sent.made} {...(madeWith !== undefined && { related: madeWith })} />}
            </div>
          )
        }
        return (
          <form
            id={formId}
            noValidate
            className={className ?? 'flex flex-col gap-4'}
            onSubmit={(event) => {
              event.preventDefault()
              void onSubmit()
            }}
          >
            {typeof validate === 'string' && <FormChecks function={validate} values={withoutSecrets(form.values, secrets)} pressed={pressed} show={(errors) => form.readFailed('validate', errors)} onProblems={setProblems} />}
            {keeps && <KeepAnswers tree={node} values={form.values} given={route.given} replace={route.replace} />}
            <DefaultErrors />
            {target && partly.length > 0 && <MadeLinks model={target} view={views[target.name]} records={partly} {...(madeWith !== undefined && { related: madeWith })} />}
            {children.filter((_, index) => index !== answeredAt)}
            <div>
              <Button variant="primary" type="submit" loading={running} disabled={form.blocked || form.busy || problems > 0 || (waitsForAnswers === true && !form.complete)}>
                {countedText(submit, eachCount(form.values)) ?? ''}
              </Button>
            </div>
          </form>
        )
      }}
    </FlowFormProvider>
    </AnsweringForm.Provider>
  )
}

/** A form's `Answered` part: its title over its children, one under another, in the answer, which its form draws once it is sent. */
export const AnsweredBlock = ({ node, children, className }: BlockProps) => {
  const { title } = propsOf<AnsweredProps>(node)
  const answer = useFlowForm()?.data[formAnswerName(useAnsweringForm() ?? node)]
  return (
    <div className={className ?? 'flex flex-col gap-4'}>
      {typeof title === 'string' && <h2 className="text-base font-semibold text-foreground">{title}</h2>}
      <RecordScope value={{ item: answer }}>{children}</RecordScope>
    </div>
  )
}

