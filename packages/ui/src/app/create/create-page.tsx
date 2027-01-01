import { useEffect, useMemo, useState } from 'react'
import { createFormNames, defaultCreatePage, drawsDefaultForm, isLayoutNode, scopeValue, walkTree, type LayoutNode } from '@protobase/layout'
import { useFlowGo } from '../dialogs/flow-go'
import type { GoStep } from '../dialogs/flow-steps'
import { appPath, type AppAddress, type ResourceModel, type ViewModel } from '@protobase/schema'
import { humanize } from '../../live/naming'
import { Notice, useAdminMeta, usePermissions } from '../meta-gate'
import { can } from '../permissions'
import { RenderNode } from '../pages/render-node'
import { useNavigationGuard } from '../router'
import { useAppAddress } from '../use-app-address'
import { CreateSessionProvider } from './create-session'
import { RecordFormProvider } from './record-form'
import { createCalls } from './create-offered'
import { CreatedPage } from './created-page'
import { useCreateForm, type CreateDefaults, type MadeRecord } from './use-create-form'
import { keptAnswers, valuesText } from './kept-answers'
import { fieldClears, HiddenFields } from './hidden-fields'
import { text as appText } from '../messages'
import { text } from './messages'
import { keptOpen } from '../pages/blocks/kept-open'

type CreatePageProps = {
  resource: string
  values?: Readonly<Record<string, string>>
  /** Told the address's values the form keeps there before it writes them, so the route knows the change is its own. */
  onKept?: (text: string) => void
}

/** `/:resource/new`: the view's create form, a tree, filled in with the address's `values`; on success it opens the new record. */
export const CreatePage = ({ resource, values, onKept }: CreatePageProps) => {
  const meta = useAdminMeta()
  const model = meta.resources[resource]
  const permissions = usePermissions(resource)
  if (!model) return <Notice title={appText('notFound')}>{appText('noResource', { name: resource })}</Notice>
  if (!createCalls(meta.views[resource]) && !can(permissions, 'create')) return <Notice title={text('notAllowed')}>{text('cannotCreate', { plural: meta.views[resource]?.names?.plural.toLowerCase() ?? resource })}</Notice>
  return <LoadedCreate resource={resource} values={values} {...(onKept && { onKept })} />
}

/**
 * The tree the create page draws: the one `/meta` gives, which the server makes the default form when the view has
 * none; the default form of the caller's fields for a `/meta` made without a server, such as a story's.
 */
const createTree = (model: ResourceModel, view: ViewModel | undefined): LayoutNode => {
  const served = view?.createPage as LayoutNode | undefined
  if (served && !drawsDefaultForm(served)) return served
  return defaultCreatePage(model, view, { details: text('details'), otherFields: text('otherFields') }, served?.props)
}

const defaultsOf = (tree: LayoutNode): CreateDefaults | undefined => {
  const { defaults, defaultsQuery, defaultsSeed } = tree.props
  if (typeof defaults !== 'string') return
  return {
    function: defaults,
    ...(typeof defaultsQuery === 'object' && defaultsQuery !== null && !Array.isArray(defaultsQuery) && { query: defaultsQuery as CreateDefaults['query'] }),
    ...(typeof defaultsSeed === 'string' && { seed: defaultsSeed }),
  }
}

// The tree's own block of a kind, among the root's children for `Created`, anywhere for `CreateCount`
const ownBlock = (tree: LayoutNode, type: string, deep: boolean): LayoutNode | undefined => {
  for (const child of tree.children) {
    if (!isLayoutNode(child) || child.custom) continue
    if (child.type === type) return child
    const found = deep ? ownBlock(child, type, deep) : undefined
    if (found) return found
  }
  return undefined
}

// The names of the tree's Details whose being open the address keeps
const detailsNames = (tree: LayoutNode) => {
  const names: string[] = []
  walkTree(tree, (node) => {
    if (!node.custom && node.type === 'Details' && typeof node.props.name === 'string') names.push(node.props.name)
  })
  return names
}

const countOf = (tree: LayoutNode) => {
  const node = ownBlock(tree, 'CreateCount', true)
  if (!node || typeof node.props.name !== 'string') return
  const numbered = Array.isArray(node.props.numbered) ? node.props.numbered.filter((name): name is string => typeof name === 'string') : []
  return { name: node.props.name, numbered, ...(typeof node.props.max === 'number' && { max: node.props.max }) }
}

const LoadedCreate = ({ resource, values, onKept }: CreatePageProps) => {
  const meta = useAdminMeta()
  const model = meta.resources[resource]!
  const view = meta.views[resource]
  const { address, go } = useAppAddress()
  const tree = createTree(model, view)
  // The new record, once created: the page opens it once the guard below has let go
  const [newRecord, setNewRecord] = useState<AppAddress>()
  // What the page shows once its records are made, when it says, instead of opening them
  const created = ownBlock(tree, 'Created', false)
  const [made, setMade] = useState<{ records: MadeRecord[]; opens: AppAddress }>()
  const defaults = defaultsOf(tree)
  const count = countOf(tree)
  const goTo = useFlowGo()
  // The named Details open, from the address to start with
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(() => new Map(detailsNames(tree).flatMap((name) => { const open = keptOpen(values?.[name]); return open === undefined ? [] : [[name, open] as const] })))
  const answerName = typeof tree.props.answer === 'string' ? tree.props.answer : 'answer'
  // What a form that posts to a function was answered, which its `Created` part shows when it does not go elsewhere
  const [answered, setAnswered] = useState<{ answer: unknown; sent: Record<string, unknown> }>()
  const call =
    typeof tree.props.call === 'string'
      ? {
          function: tree.props.call,
          onAnswered: (answer: unknown, sent: Record<string, unknown>) => (tree.props.go === undefined ? setAnswered({ answer, sent }) : setLeaving({ answer, sent })),
        }
      : undefined
  // Where the answer says to go, once the guard below has let go: what was typed is sent, so leaving asks nothing
  const [leaving, setLeaving] = useState<{ answer: unknown; sent: Record<string, unknown> }>()
  // What a page that clears what it hides finds hidden, and what each field empties when it changes
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const clearHidden = tree.props.clearHidden === true
  const clears = useMemo(() => fieldClears(tree), [tree])
  const form = useCreateForm({
    resource,
    clears,
    ...(clearHidden && { hidden }),
    ...(typeof tree.props.validate === 'string' && { validate: tree.props.validate }),
    ...(typeof tree.props.errorTitle === 'string' && { failureTitle: tree.props.errorTitle }),
    values,
    // A field asked in two branches is one value
    fields: [...new Set(createFormNames(tree).inputs)],
    ...(defaults && { defaults }),
    ...(count && { count }),
    ...(call && { call }),
    onCreated: (_, opens, records) => (created && records && records.length > 0 ? setMade({ records, opens }) : setNewRecord(opens)),
  })
  // What is typed, or being created, is gone when the page is left; it stays across the form's steps
  useNavigationGuard(!newRecord && !made && !answered && !leaving && (form.touched || form.saving), 'input-lost', { within: appPath({ kind: 'create', resource }) })
  useEffect(() => {
    if (newRecord) go(newRecord, { replace: true })
  }, [newRecord, go])
  // What the person gave goes into the address as they give it, when the page keeps its answers there, with the parts open
  const kept = tree.props.keepAnswers === true ? { ...keptAnswers(model, form.given, form.form.values, count && { name: count.name, value: form.count }), ...Object.fromEntries([...opened].map(([name, open]) => [name, String(open)])) } : undefined
  const keptText = kept && valuesText(kept)
  useEffect(() => {
    if (keptText === undefined || newRecord || leaving || keptText === valuesText(values)) return
    onKept?.(keptText)
    const step = address?.kind === 'create' ? address.step : undefined
    go({ kind: 'create', resource, ...(keptText !== '' && { values: kept }), ...(step && { step }) }, { replace: true, keepScroll: true })
  }, [keptText])
  useEffect(() => {
    if (!leaving) return
    const step = { go: tree.props.go as GoStep['go'], ...(tree.props.newTab === true && { newTab: true }) }
    goTo(step, (path) => scopeValue({ stack: [], form: leaving.sent, data: { [answerName]: leaving.answer } }, path))
  }, [leaving])
  const session = {
    resource,
    ...(address?.kind === 'create' && address.step !== undefined && { step: address.step }),
    stepPath: (step?: string) => appPath({ kind: 'create', resource, ...((kept ?? values) && { values: kept ?? values }), ...(step !== undefined && { step }) }),
    ref: form.ref,
    noun: view?.names?.singular ?? humanize(resource),
    collection: view?.names?.plural ?? humanize(resource),
    width: view?.recordWidth,
    saving: form.saving,
    message: form.message,
    ...(form.defaultsFailure !== undefined && { defaultsFailure: form.defaultsFailure }),
    ...(count && { count: { value: form.count, set: form.setCount } }),
    opened: { isOpen: (name: string) => opened.get(name), set: (name: string, open: boolean) => setOpened((known) => new Map(known).set(name, open)) },
    onSubmit: () => void form.submit(),
    onCancel: () => go({ kind: 'list', resource }),
  }
  if (created && made) return <CreatedPage node={created} model={model} view={view} noun={session.noun} collection={session.collection} made={made.records} opens={made.opens} values={form.form.values} />
  if (answered) return <CreatedPage node={created ?? { type: 'Created', props: {}, children: [] }} model={model} view={view} noun={session.noun} collection={session.collection} made={[]} values={{ ...form.form.values, ...answered.sent }} data={{ ...form.form.data, [answerName]: answered.answer }} answer={answered.answer} />
  return (
    <CreateSessionProvider value={session}>
      <RecordFormProvider value={form.form}>
        {clearHidden && <HiddenFields tree={tree} onHidden={setHidden} />}
        <RenderNode node={tree} />
      </RecordFormProvider>
    </CreateSessionProvider>
  )
}
