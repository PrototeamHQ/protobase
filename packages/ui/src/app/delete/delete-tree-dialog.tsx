import type { MouseEvent } from 'react'
import { inApp } from '../../app-shell/breadcrumb'
import { Button } from '../../primitives/button'
import { Checkbox } from '../../primitives/checkbox'
import { Dialog } from '../../primitives/dialog'
import { Spinner } from '../../primitives/spinner'
import { LinkRow } from '../link-row'
import type { TreeRecord } from './blocking-tree'
import type { DeleteFailure } from './delete-rounds'
import { text } from './messages'

/** Where a delete of a record other records point at stands. */
export type TreeStage =
  | { stage: 'finding' }
  | { stage: 'not-found'; message: string }
  | { stage: 'choose'; records: TreeRecord[]; checked: ReadonlySet<string> }
  | { stage: 'deleting'; done: number; total: number }
  | { stage: 'refused'; failures: DeleteFailure[]; message: string }

export type DeleteTreeDialogProps = {
  /** The record's title, and its resource's singular name. */
  title: string
  noun: string
  /** The id of the record itself (`recordId`), which the tree's first records point at. */
  rootId: string
  state: TreeStage
  /** What names a record of the tree, and its resource's singular name. */
  label: (record: TreeRecord) => string
  singular: (resource: string) => string
  onToggle: (ids: string[], checked: boolean) => void
  onConfirm: () => void
  onClose: () => void
}

type RowsProps = Pick<DeleteTreeDialogProps, 'label' | 'singular' | 'onToggle' | 'onClose'> & { parent: string; nested?: boolean; byParent: Map<string, TreeRecord[]>; checked: ReadonlySet<string> }

// The records pointing at `parent`, each with its checkbox and a link to its page, and below it those pointing at it
const Rows = ({ parent, nested = false, byParent, checked, label, singular, onToggle, onClose }: RowsProps) => (
  <ul className={nested ? 'ml-6' : undefined}>
    {(byParent.get(parent) ?? []).map((record) => (
      <li key={record.id}>
        <div className="flex items-center gap-2">
          <Checkbox checked={checked.has(record.id)} label={text('include', { title: label(record) })} onChange={(on) => onToggle([record.id], on)} />
          <div className="min-w-0 flex-1">
            <LinkRow to={{ kind: 'record', resource: record.resource, key: record.parts.length === 1 ? record.parts[0]! : record.parts }} label={label(record)} trailing={singular(record.resource)} onClick={(event: MouseEvent) => inApp(event) && onClose()} />
          </div>
        </div>
        {byParent.has(record.id) && <Rows parent={record.id} nested byParent={byParent} checked={checked} label={label} singular={singular} onToggle={onToggle} onClose={onClose} />}
      </li>
    ))}
  </ul>
)

const grouped = (records: TreeRecord[]) => {
  const byParent = new Map<string, TreeRecord[]>()
  for (const record of records) byParent.set(record.parent, [...(byParent.get(record.parent) ?? []), record])
  return byParent
}

const deleteButton = (count: number, onConfirm: () => void, ready: boolean, busy = false) => (
  <Button variant="primary" className="bg-danger hover:bg-danger/90" disabled={!ready} loading={busy} onClick={onConfirm}>
    {text('deleteRecords', { count })}
  </Button>
)

/**
 * The delete of a record other records point at, over the page: while it finds them, a loader; then the tree of them,
 * each a link to its page with a checkbox, which deletes them and the record once every box is checked; and when the
 * record still could not be deleted, the records the API refused and why.
 */
export const DeleteTreeDialog = ({ title, noun, rootId, state, label, singular, onToggle, onConfirm, onClose }: DeleteTreeDialogProps) => {
  const heading = text('treeTitle', { title })
  const cancel = <Button onClick={onClose}>{text('cancel')}</Button>
  const close = <Button variant="primary" onClick={onClose}>{text('close')}</Button>
  if (state.stage === 'finding') {
    return (
      <Dialog title={heading} onClose={onClose} actions={cancel}>
        <p className="flex items-center gap-2 text-muted-foreground"><Spinner />{text('findingRecords')}</p>
      </Dialog>
    )
  }
  if (state.stage === 'not-found') return <Dialog title={text('couldNotDelete', { title })} description={`${text('couldNotFind')} ${state.message}`} onClose={onClose} actions={close} />
  if (state.stage === 'deleting') return <Dialog title={text('deleting')} description={text('progress', { done: state.done, total: state.total })} onClose={() => undefined} actions={deleteButton(state.total, () => undefined, false, true)} />
  if (state.stage === 'refused') {
    return (
      <Dialog title={text('couldNotDelete', { title })} description={text('permissionErrors', { title })} onClose={onClose} actions={close}>
        <ul className="divide-y rounded-md border">
          {state.failures.map(({ record, message }) => (
            <li key={record.id} className="px-1">
              <LinkRow to={{ kind: 'record', resource: record.resource, key: record.parts.length === 1 ? record.parts[0]! : record.parts }} label={label(record)} trailing={singular(record.resource)} onClick={(event: MouseEvent) => inApp(event) && onClose()} />
              <span className="block px-2 pb-2 text-xs text-danger-text">{message}</span>
            </li>
          ))}
          <li className="px-3 py-2">
            <span className="font-medium">{title}</span>
            <span className="block text-xs text-danger-text">{state.message}</span>
          </li>
        </ul>
      </Dialog>
    )
  }
  const { records, checked } = state
  // Nothing points at it after all: the plain question
  if (records.length === 0) return <Dialog title={text('confirmTitle', { title })} description={text('confirmDescription', { noun, title })} onClose={onClose} actions={<>{cancel}{deleteButton(1, onConfirm, true)}</>} />
  const all = records.every((record) => checked.has(record.id))
  const some = records.some((record) => checked.has(record.id))
  return (
    <Dialog title={heading} description={text('treeDescription', { noun })} onClose={onClose} actions={<>{cancel}{deleteButton(records.length + 1, onConfirm, all)}</>}>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 px-0.5">
          <Checkbox checked={all} indeterminate={some && !all} label={text('selectAll')} onChange={() => onToggle(records.map((record) => record.id), !all)} />
          <span className="text-muted-foreground">{text('selectAll')}</span>
        </div>
        <Rows parent={rootId} byParent={grouped(records)} checked={checked} label={label} singular={singular} onToggle={onToggle} onClose={onClose} />
      </div>
    </Dialog>
  )
}
