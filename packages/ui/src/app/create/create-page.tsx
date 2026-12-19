import { useEffect, useState } from 'react'
import { createFormNames, defaultCreatePage, drawsDefaultForm, type LayoutNode } from '@protobase/layout'
import { appPath, type AppAddress, type ResourceModel, type ViewModel } from '@protobase/schema'
import { humanize } from '../../live/naming'
import { Notice, useAdminMeta, usePermissions } from '../meta-gate'
import { can } from '../permissions'
import { RenderNode } from '../pages/render-node'
import { useNavigationGuard } from '../router'
import { useAppAddress } from '../use-app-address'
import { CreateSessionProvider } from './create-session'
import { RecordFormProvider } from './record-form'
import { useCreateForm, type CreateDefaults } from './use-create-form'
import { text as appText } from '../messages'
import { text } from './messages'

type CreatePageProps = { resource: string; values?: Readonly<Record<string, string>> }

/** `/:resource/new`: the view's create form, a tree, filled in with the address's `values`; on success it opens the new record. */
export const CreatePage = ({ resource, values }: CreatePageProps) => {
  const meta = useAdminMeta()
  const model = meta.resources[resource]
  const permissions = usePermissions(resource)
  if (!model) return <Notice title={appText('notFound')}>{appText('noResource', { name: resource })}</Notice>
  if (!can(permissions, 'create')) return <Notice title={text('notAllowed')}>{text('cannotCreate', { plural: meta.views[resource]?.names?.plural.toLowerCase() ?? resource })}</Notice>
  return <LoadedCreate resource={resource} values={values} />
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
  const { defaults, defaultsQuery } = tree.props
  if (typeof defaults !== 'string') return
  return { function: defaults, ...(typeof defaultsQuery === 'object' && defaultsQuery !== null && !Array.isArray(defaultsQuery) && { query: defaultsQuery as CreateDefaults['query'] }) }
}

const LoadedCreate = ({ resource, values }: CreatePageProps) => {
  const meta = useAdminMeta()
  const model = meta.resources[resource]!
  const view = meta.views[resource]
  const { go } = useAppAddress()
  const tree = createTree(model, view)
  // The new record, once created: the page opens it once the guard below has let go
  const [newRecord, setNewRecord] = useState<AppAddress>()
  const defaults = defaultsOf(tree)
  const form = useCreateForm({ resource, values, fields: createFormNames(tree).inputs, ...(defaults && { defaults }), onCreated: (_, opens) => setNewRecord(opens) })
  // What is typed, or being created, is gone when the page is left; it stays across the form's steps
  useNavigationGuard(!newRecord && (form.touched || form.saving), 'input-lost', { within: appPath({ kind: 'create', resource }) })
  useEffect(() => {
    if (newRecord) go(newRecord, { replace: true })
  }, [newRecord, go])
  const session = {
    resource,
    ...(values && { values }),
    ref: form.ref,
    noun: view?.names?.singular ?? humanize(resource),
    collection: view?.names?.plural ?? humanize(resource),
    width: view?.recordWidth,
    saving: form.saving,
    message: form.message,
    ...(form.defaultsFailure !== undefined && { defaultsFailure: form.defaultsFailure }),
    onSubmit: () => void form.submit(),
    onCancel: () => go({ kind: 'list', resource }),
  }
  return (
    <CreateSessionProvider value={session}>
      <RecordFormProvider value={form.form}>
        <RenderNode node={tree} />
      </RecordFormProvider>
    </CreateSessionProvider>
  )
}
