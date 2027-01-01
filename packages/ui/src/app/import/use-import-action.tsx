import { Upload } from 'lucide-react'
import { useState } from 'react'
import type { ResourceModel } from '@protobase/schema'
import type { ListAction } from '../list-action-button'
import { useAdminMeta, usePermissions } from '../meta-gate'
import { can } from '../permissions'
import { lazyComponent } from '../lazy-component'
import { fieldsResource } from './new-table/create-table-ops'
import { text } from './messages'

// The import itself loads as its dialog opens
const ImportDialog = lazyComponent(() => import('./import-dialog').then((module) => module.ImportDialog))
const ImportTableDialog = lazyComponent(() => import('./new-table/import-table-dialog').then((module) => module.ImportTableDialog))

/**
 * The list page's Import, for a user who may create records of a resource whose view does not turn it off
 * (`.import(false)`), and the import dialog it opens. The server checks every write as it would a single one. A view
 * with `.import('table')`, the tables users add, makes a new table from the file instead, for a user who may create
 * tables and their fields.
 */
export const useImportAction = (model: ResourceModel) => {
  const { resources, views } = useAdminMeta()
  const permissions = usePermissions(model.name)
  const fieldPermissions = usePermissions(fieldsResource)
  const [open, setOpen] = useState(false)
  const mode = views[model.name]?.import
  if (mode === false || !can(permissions, 'create')) return
  if (mode === 'table' && !can(fieldPermissions, 'create')) return
  const close = () => setOpen(false)
  const action: ListAction = { id: 'import', name: mode === 'table' ? text('fromFile') : text('import'), icon: Upload, opensDialog: true, onRun: () => setOpen(true) }
  const dialog = mode === 'table' ? <ImportTableDialog tables={model} resources={resources} views={views} onClose={close} /> : <ImportDialog model={model} resources={resources} views={views} canUpdate={can(permissions, 'update')} onClose={close} />
  return { action, dialog: open && dialog }
}
