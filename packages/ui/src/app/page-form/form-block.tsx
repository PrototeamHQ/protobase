import { cn } from '../../lib/cn'
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { countedText, formAnswerName, isLayoutNode, scopeValue, type AnswerAgainProps, type AnsweredProps, type FormProps, type LayoutNode } from '@protobase/layout'
import type { AppAddress } from '@protobase/schema'
import { fillAddressFrom, fillText, flowBody, valueText } from '@protobase/schema/internal'
import { AppLink } from '../use-app-address'
import { Button } from '../../primitives/button'
import { useClient } from '../../data/api-provider'
import { useAdminMeta } from '../meta-gate'
import { MadeLinks } from '../create/made-links'
import { recordKey } from '../../live/model-helpers'
import { FormErrorLines, FormErrors } from '../dialogs/errors-block'
import { failureErrors } from '../dialogs/form-errors'
import { FormButton } from '../state/form-button'
import { useActionGroup } from '../pages/action-outcome'
import { DensityProvider } from '../../primitives/density'
import { useHolds } from '../state/state-reads'
import { FlowFormProvider, useFlowForm, type FlowFormHandle } from '../dialogs/flow-form'
import { GoRefused, useFlowGo } from '../dialogs/flow-go'
import { holdsOn } from '../dialogs/flow-steps'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { usePageParamValues, usePageParamsIfAny } from '../pages/page-params'
import { givenAnswers, KeepAnswers } from './kept-answers'
import { sentBody } from './sent-body'
import { FormChecks } from './form-checks'
import { withoutSecrets } from '../dialogs/flow-form'
import { useRouter } from '../router'
import { useLeaveHold } from './leave-hold'
import { formPlace, StashProvider, takeStashedAnswers, useStashSection } from './stashed-answers'
import { secretInputNames } from '@protobase/layout'
import { RecordScope, useScopeStack, valueScopeOf } from '../pages/record-scope'
import { useSetOpen } from '../state/page-state'
import { useRefreshPage, useRefreshResource } from '../pages/use-layout-data'
import { ErrorBanner } from '../error-banner'
import { text as createText } from '../create/messages'
import { KeptFilesProvider, useKeptFileStore, type KeptFile } from './kept-files'
import { useOptionalAuth } from '../../auth/auth-provider'
import { useLayoutRecord } from '../pages/record-scope'

// The form whose answer an `Answered` inside it shows, and how it starts again, empty
const AnsweringForm = createContext<{ node: LayoutNode; startAgain: () => void } | undefined>(undefined)
const useAnsweringForm = () => useContext(AnsweringForm)

const DefaultErrors = () => (useFlowForm()?.errorsPlaced ? null : <FormErrors />)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** What a sent form shows: the records it made, when it made some. */
type Sent = { made: ReadonlyArray<Record<string, unknown>> }

/** What the form's call answered, and the records it made. */
type Done = { answer: unknown; made: ReadonlyArray<Record<string, unknown>> }

/**
 * A page's form (`<Form>`): a dialog's inputs where it sits, and its submit button. It sends its body, filled from the
 * record around it, the page's parameters and the inputs as they are then, to its function, or as the fields of the
 * records it creates, one for each item of `each`; a failure shows under the inputs it names. Then it goes where `go`
 * says, or shows its `Answered` part in place of the inputs, reading the answer as `@data.<answer>`, with a link to each
 * record made.
 */
// A form whose answer a screen reader reads as it replaces the form: a polite live region around both, there before it answers
const Announced = ({ on, children }: { on: boolean; children: ReactNode }) => (on ? <div aria-live="polite">{children}</div> : <>{children}</>)

export const FormBlock = ({ node, at = '', children, slots, className }: BlockProps) => {
  const { submit, call, body, create, each, go, newTab, keepAnswers, oneByOne, errorTitle, openMade, submitDisabled, validate, madeWith, clearHidden, bodiesFrom, again, row, closes, failure, leaveOut, density, keepRefusal, announce, goWhen, validateEmpty } = propsOf<FormProps>(node)
  const compact = density === 'compact'
  // The ActionGroup around it, whose one line a form with failure group says its refusals in
  const group = useActionGroup()
  // Its parts one under another, closer in a compact form, which keeps that room under classes of its own too
  const stacked = compact ? (className ? cn(className, 'space-y-3') : 'flex flex-col gap-3') : (className ?? 'flex flex-col gap-4')
  const { resources, views } = useAdminMeta()
  const client = useClient()
  const stack = useScopeStack()
  const params = usePageParamValues()
  // Where a form that keeps its answers holds them, and starts from
  const route = usePageParamsIfAny()
  const keeps = keepAnswers === true && route !== undefined
  // Back from another site the form left for, such as a code host's install page, it starts from the answers it kept
  const { path: pagePath } = useRouter()
  const auth = useOptionalAuth()
  const around = useLayoutRecord()
  const section = useStashSection()
  const place = formPlace({ at, ...(section !== undefined && { section }), form: String(call ?? create ?? ''), ...(around && { record: JSON.stringify(around.key) }), ...(auth?.state.kind === 'signed-in' && { user: auth.state.user.id }) })
  const [given] = useState(() => {
    // A record's key comes back as its resource's key field holds it: a whole number as one, a bigint as text, as the API
    // gives it, which no number could hold exactly
    const numericKey = (resource: string) => {
      const model = resources[resource]
      return model?.fields[model.primaryKey[0] ?? '']?.type === 'integer'
    }
    const kept = keeps ? givenAnswers(node, route.given, numericKey) : undefined
    const stashed = takeStashedAnswers(pagePath, place)
    return stashed ? { ...kept, ...stashed } : kept
  })
  const goTo = useFlowGo()
  const refresh = useRefreshResource()
  const refreshPage = useRefreshPage()
  const setOpen = useSetOpen()
  // How many times a form that stays for the next entry was sent: each starts it afresh
  const [round, setRound] = useState(0)
  // Each new round is an empty form, whose problems show again only once it is pressed
  const nextRound = () => {
    setPressed(false)
    setRound((count) => count + 1)
  }
  const formId = useId()
  const [running, setRunning] = useState(false)
  // One send at a time, as Ctrl+Enter or a ChoiceButton submits the form whatever its button says; while it sends,
  // leaving asks first, and an answer that comes once the form is gone goes nowhere
  const sending = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const leaving = useLeaveHold()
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
  // The files its `FileInput`s keep, posted once its call answered; a failed one holds what the call answered
  const kept = useKeptFileStore()
  const [unsent, setUnsent] = useState<{ done: Done; files: readonly KeptFile[]; error: unknown }>()

  const send = async (handle: FlowFormHandle) => {
    // A form that clears what it hides sends only the inputs that show
    const form = clearHidden === true ? { ...handle, values: Object.fromEntries(Object.entries(handle.values).filter(([input]) => handle.drawn.has(input))) } : handle
    const scope = (formValues: Record<string, unknown>, data: Record<string, unknown>) => ({ ...valueScopeOf(stack), params, form: formValues, data })
    // Its body as written, filled from the answers and the page, or without one the answers as they were given, never
    // read as a template; either without each key whose leaveOut condition holds on the answers
    const filled = (formValues: Record<string, unknown>) => {
      const lookup = (path: string) => scopeValue(scope(formValues, form.data), path)
      const sent = sentBody(body, formValues, lookup)
      if (!leaveOut) return sent
      return Object.fromEntries(Object.entries(sent).filter(([key]) => leaveOut[key] === undefined || !holdsOn(leaveOut[key], lookup)))
    }
    if (call !== undefined) {
      const answer = await client.invoke<unknown>(String(call), { method: 'POST', body: filled({ ...form.values }) })
      return { answer, made: [] }
    }
    const resource = String(create)
    // One record for each item of `each`, its slot reading that item, all in one transaction
    const items = each === undefined ? [undefined] : Array.isArray(form.values[String(each)]) ? (form.values[String(each)] as unknown[]) : []
    const bodies = typeof bodiesFrom === 'string' ? await workedOut(bodiesFrom, items, withoutSecrets(form.values, secrets)) : items.map((item) => filled(each === undefined ? { ...form.values } : { ...form.values, [String(each)]: item }))
    const made = oneByOne === true ? await oneAfterAnother(resource, bodies) : bodies.length === 1
        ? [(await client.create(resource, bodies[0]!)).record]
        : (await client.batchWrite(bodies.map((data) => ({ op: 'create' as const, resource, data })))).results.flatMap((result) => (result.op === 'create' ? [result.record] : []))
    void refresh(resource)
    return { answer: made.length === 1 ? made[0] : made, made }
  }

  // The records' fields as the app's function works them out, one for each item, in one call
  const workedOut = async (called: string, items: unknown[], answers: Record<string, unknown>) => {
    const answer = await client.invoke<unknown>(called, { method: 'POST', body: { items, answers } })
    const bodies = isObject(answer) && Array.isArray(answer.bodies) ? answer.bodies : undefined
    if (!bodies || bodies.length !== items.length || !bodies.every(isObject)) throw new Error(createText('bodiesNotWorkedOut', { function: called, count: items.length }))
    return bodies as Record<string, unknown>[]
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

  // Each kept file to where its `send` says, its slots reading what the call answered as `@data.<answer>`, one after
  // another; on a failure, the files not yet sent, which the form holds while it no longer draws their inputs
  const sendFiles = async (form: FlowFormHandle, done: Done, files: readonly KeptFile[]) => {
    const lookup = (path: string) => scopeValue({ ...valueScopeOf(stack), params, form: form.values, data: { ...form.data, [name]: done.answer } }, path)
    for (const [at, { file, send: to }] of files.entries()) {
      if (!file || !to) continue
      // A file sent only for some answers stays unsent for the others, such as an app whose payment was declined
      if (to.when !== undefined && !holdsOn(to.when, lookup)) continue
      const where = flowBody({ path: to.path ?? '', query: to.query ?? {} }, lookup) as { path: string; query: Record<string, unknown> }
      const failed = await client
        .invoke<unknown>(to.function, { method: 'POST', raw: file, ...(where.path !== '' && { path: where.path }), query: Object.fromEntries(Object.entries(where.query).map(([key, value]) => [key, String(value ?? '')])) })
        .then(
          () => undefined,
          (error: unknown) => ({ error }),
        )
      if (failed) return { files: files.slice(at), error: failed.error }
    }
    return undefined
  }

  // Its button's words: its lines, which read the form's state, or its text, counted
  const lines = Array.isArray(submit) ? submit : undefined
  const buttonWords = (form: FlowFormHandle) => (Array.isArray(submit) ? '' : (countedText(submit, eachCount(form.values)) ?? ''))

  return (
    <StashProvider value={{ path: pagePath, at: place, secrets }}>
    <AnsweringForm.Provider value={{ node, startAgain: () => {
      setSent(undefined)
      nextRound()
    } }}>
    <KeptFilesProvider value={kept.value}>
    <DensityProvider value={compact ? 'compact' : 'default'}>
    <Announced on={announce === true}>
    <FlowFormProvider key={round} tree={node} {...(given && round === 0 && { given })} {...(typeof errorTitle === 'string' && { errorTitle })} keepRefusal={keepRefusal === true}>
      {(form) => {
        // The kept files go after the call, and a failure keeps what it answered, so sending them again calls nothing twice
        const afterCall = async (done: Done, files: readonly KeptFile[]) => {
          setRunning(true)
          leaving.hold()
          const failed = await sendFiles(form, done, files)
          setRunning(false)
          leaving.free()
          if (!mounted.current) return
          form.report('sent')
          if (failed) return setUnsent({ done, ...failed })
          setUnsent(undefined)
          try {
            finish(done)
          } catch (error) {
            // A place its go may not lead to fails the form in the app's words
            if (!(error instanceof GoRefused)) throw error
            form.fail(failureErrors(error))
            form.report('failed')
          }
        }
        const onSubmit = async (element: HTMLFormElement) => {
          if (sending.current) return
          setPressed(true)
          if (form.busy) return
          // A refused answer takes the focus, as the browser's own check moves it to the first field it refuses
          if (!form.check()) return void requestAnimationFrame(() => element.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
          // A read's refusal, such as of its file, holds a ChoiceButton's press as it holds the form's own button
          if (form.refused || problems > 0 || kept.missing) return
          sending.current = true
          setRunning(true)
          leaving.hold()
          form.report('sending')
          // In a group that says its refusals in one line, its send holds the group's other buttons
          const shared = failure === 'group' ? group : undefined
          shared?.busy?.(true)
          const done = await send(form).then(
            (outcome) => outcome,
            (error: unknown) => {
              const errors = failureErrors(error)
              if (!shared?.failed) {
                form.fail(errors)
                return undefined
              }
              // What names an input stays under it; the rest is the group's line
              form.fail(errors.filter((entry) => entry.field !== undefined))
              if (errors.some((entry) => entry.field === undefined)) shared.failed(error)
              return undefined
            },
          )
          leaving.free()
          shared?.busy?.(false)
          if (!mounted.current || !done) {
            sending.current = false
            if (!mounted.current) return
            setRunning(false)
            return form.report('failed')
          }
          // A send that went through clears what the group said before, and says nothing of its own
          shared?.ran?.({ label: '', quiet: true })
          // It sends once until its kept files went too, `@form.sending` holding meanwhile, so a second press calls nothing
          await afterCall(done, [...kept.files.values()]).finally(() => {
            sending.current = false
          })
        }
        const finish = (done: Done) => {
          // A form an Open showed goes back to it once sent, and the page reads again, so what it changed shows there, such as
          // the address under "Change address"
          if (closes !== undefined) {
            setOpen(closes, false)
            void refreshPage()
            return
          }
          // One that stays for the next entry starts afresh, and the page reads again, so what it made shows at once
          if (again === true) {
            void refreshPage()
            return nextRound()
          }
          if (openMade === true && target) return goTo({ go: done.made.length === 1 ? { kind: 'record', resource: target.name, key: recordKey(target, done.made[0]!) } : { kind: 'list', resource: target.name } }, () => undefined)
          // A go for some answers only goes while its condition holds over what was answered, else the form shows its answer
          const answered = (path: string) => scopeValue({ ...valueScopeOf(stack), params, form: form.values, data: { ...form.data, [name]: done.answer } }, path)
          if (go !== undefined && (goWhen === undefined || holdsOn(goWhen, answered))) return goTo({ go: go as string | AppAddress, ...(newTab === true && { newTab: true }) }, (path) => scopeValue({ ...valueScopeOf(stack), params, form: form.values, data: { ...form.data, [name]: done.answer } }, path))
          form.answer(name, done.answer)
          setSent({ made: done.made })
        }
        // A file whose send says how the form ends without it ends so: its words, what the server said, its link
        const ending = unsent?.files[0]?.send?.failed
        if (unsent && ending) {
          const lookup = (path: string) => scopeValue({ ...valueScopeOf(stack), params, form: form.values, data: { ...form.data, [name]: unsent.done.answer } }, path)
          const said = unsent.error instanceof Error ? unsent.error.message : createText('fileNotSent')
          // The line and its link are one alert, so a screen reader reads both
          return (
            <div role="alert" className={stacked}>
              <p className="text-body text-danger-text">
                {fillText(ending.text, (path) => valueText(lookup(path)))}: {said}
              </p>
              {ending.to && ending.link !== undefined && (
                <div>
                  <AppLink to={fillAddressFrom(ending.to, lookup)} className="font-medium text-primary-text hover:underline">
                    {ending.link}
                  </AppLink>
                </div>
              )}
            </div>
          )
        }
        if (unsent) {
          return (
            <div className={stacked}>
              <ErrorBanner title={createText('fileNotSent')} error={unsent.error} />
              <div>
                <Button variant="primary" loading={running} onClick={() => void afterCall(unsent.done, unsent.files)}>
                  {createText('sendFileAgain')}
                </Button>
              </div>
            </div>
          )
        }
        if (sent) {
          return (
            <div className={stacked}>
              {answeredAt >= 0 && children[answeredAt]}
              {target && sent.made.length > 0 && <MadeLinks model={target} view={views[target.name]} records={sent.made} {...(madeWith !== undefined && { related: madeWith })} />}
            </div>
          )
        }
        const inputs = children.filter((_, index) => index !== answeredAt)
        return (
          <form
            id={formId}
            noValidate
            className={stacked}
            onSubmit={(event) => {
              event.preventDefault()
              void onSubmit(event.currentTarget)
            }}
          >
            {typeof validate === 'string' && <FormChecks function={validate} values={withoutSecrets(form.values, secrets)} pressed={pressed || validateEmpty === true} show={(errors) => form.readFailed('validate', errors)} onProblems={setProblems} />}
            {keeps && <KeepAnswers tree={node} values={form.values} given={route.given} replace={route.replace} />}
            {failure !== 'line' && <DefaultErrors />}
            {target && partly.length > 0 && <MadeLinks model={target} view={views[target.name]} records={partly} {...(madeWith !== undefined && { related: madeWith })} />}
            {/* In one row, the inputs share its width and the button keeps its own, level with their foot */}
            {/* A compact form keeps its 12px between fields under classes of its own, which reach no input in a contents box */}
            <div className={row === true ? 'flex flex-col gap-4 sm:flex-row sm:items-end' : compact ? 'flex flex-col gap-3' : 'contents'}>
              {row === true ? <div className="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:items-end [&>*]:min-w-0 sm:[&>*]:flex-1">{inputs}</div> : inputs}
              {!row && failure === 'line' && <FormErrorLines />}
              {/* Its button, and what sits beside it, such as a link back */}
              <div className={cn('flex flex-wrap items-center', compact ? 'gap-2' : 'gap-3')}>
                <FormButton variant="primary" type="submit" data-own-submit="" loading={running} lines={lines} fallback={buttonWords(form)} {...(submitDisabled !== undefined && { disabledWhen: submitDisabled })} held={form.blocked || form.busy || problems > 0 || kept.missing} />
                {slots.beside}
              </div>
            </div>
            {row === true && failure === 'line' && <FormErrorLines />}
          </form>
        )
      }}
    </FlowFormProvider>
    </Announced>
    </DensityProvider>
    </KeptFilesProvider>
    </AnsweringForm.Provider>
    </StashProvider>
  )
}

/** An `AnswerAgain` button: starts the form whose answer shows around it again, its inputs empty. */
export const AnswerAgainBlock = ({ node, className }: BlockProps) => {
  const { label } = propsOf<AnswerAgainProps>(node)
  const answering = useAnsweringForm()
  if (!answering || typeof label !== 'string') return null
  return (
    <Button className={className} onClick={answering.startAgain}>
      {label}
    </Button>
  )
}

/** A form's `Answered` part: its title over its children, one under another, in the answer, which its form draws once it is sent. */
export const AnsweredBlock = ({ node, children, className }: BlockProps) => {
  const { title, again, focus, alert } = propsOf<AnsweredProps>(node)
  const heading = useRef<HTMLHeadingElement>(null)
  // A condition over what was answered moves it for some answers only
  const holds = useHolds(typeof focus === 'string' ? focus : undefined)
  const focused = focus === true || holds
  // It shows once, as the form is sent, so the focus moves once
  useEffect(() => {
    if (focused) heading.current?.focus()
  }, [focused])
  const answering = useAnsweringForm()
  const answer = useFlowForm()?.data[formAnswerName(answering?.node ?? node)]
  return (
    <div className={className ?? 'flex flex-col gap-4'} {...(alert === true && { role: 'alert' })}>
      {typeof title === 'string' && (
        <h2 ref={heading} tabIndex={focus !== undefined && focus !== false ? -1 : undefined} className="text-base font-semibold text-foreground outline-none">
          {title}
        </h2>
      )}
      <RecordScope value={{ item: answer }}>{children}</RecordScope>
      {typeof again === 'string' && answering && (
        <div>
          <Button onClick={answering.startAgain}>{again}</Button>
        </div>
      )}
    </div>
  )
}

