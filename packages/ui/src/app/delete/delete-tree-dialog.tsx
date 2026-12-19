import type { MouseEvent } from 'react'
import { inApp } from '../../app-shell/breadcrumb'
import { Button } from '../../primitives/button'
import { Checkbox } from '../../primitives/checkbox'
import { Dialog } from '../../primitives/dialog'
import { Spinner } from '../../primitives/spinner'
import { TrueMark } from '../../primitives/true-mark'
import { LinkRow } from '../link-row'
import type { TreeRecord } from './blocking-tree'
import { text } from './messages'

/** Where a delete of a record other records point at stands. */
export type TreeStage =
  | { stage: 'finding' }
  | { stage: 'not-found'; message: string }
  /** `deleting` once confirmed, with the records `deleted` so far. */
  | { stage: 'choose'; records: TreeRecord[]; checked: ReadonlySet<string>; deleting?: boolean; deleted?: ReadonlySet<string> }
  | { stage: 'refused' }
  /** Some of the records changed since they were found, so the batch deleted nothing. */
  | { stage: 'changed' }
  /** No answer said whether the batch committed, such as when the connection dropped. */
  | { stage: 'unknown' }
  /** Reading the record before the batch failed, so nothing was sent: the server's `message`, or none when it was not reached. */
  | { stage: 'failed'; message?: string }
  /** Records that point at each other in a circle, which no order of deletes removes. */
  | { stage: 'circular'; records: TreeRecord[] }
  /** More records than one batch takes. */
  | { stage: 'too-many'; count: number; limit: number }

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
  /** Finds the records again, after some changed. */
  onRetry: () => void
  onClose: () => void
}

type RowsProps = Pick<DeleteTreeDialogProps, 'label' | 'singular' | 'onToggle' | 'onClose'> & { parent: string; nested?: boolean; byParent: Map<string, TreeRecord[]>; checked: ReadonlySet<string>; deleting: boolean; deleted: ReadonlySet<string> }

// The records pointing at `parent`, each with its checkbox and a link to its page, and below it those pointing at it
const Rows = ({ parent, nested = false, byParent, checked, deleting, deleted, label, singular, onToggle, onClose }: RowsProps) => (
  <ul className={nested ? 'ml-6' : undefined}>
    {(byParent.get(parent) ?? []).map((record) => (
      <li key={record.id}>
        <div className="flex items-center gap-2">
          {deleted.has(record.id) ? (
            <TrueMark label={text('deletedRecord', { title: label(record) })} />
          ) : (
            <Checkbox checked={checked.has(record.id)} disabled={deleting} label={text('include', { title: label(record) })} onChange={(on) => onToggle([record.id], on)} />
          )}
          <div className="min-w-0 flex-1">
            <LinkRow to={{ kind: 'record', resource: record.resource, key: record.parts.length === 1 ? record.parts[0]! : record.parts }} label={label(record)} trailing={singular(record.resource)} onClick={(event: MouseEvent) => (deleting ? event.preventDefault() : inApp(event) && onClose())} />
          </div>
        </div>
        {byParent.has(record.id) && <Rows parent={record.id} nested byParent={byParent} checked={checked} deleting={deleting} deleted={deleted} label={label} singular={singular} onToggle={onToggle} onClose={onClose} />}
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
 * each a link to its page with a checkbox, which deletes them and the record together once every box is checked, a
 * tick on every row once they are gone; and when the server refused, that permission errors kept all of them.
 */
export const DeleteTreeDialog = ({ title, noun, rootId, state, label, singular, onToggle, onConfirm, onRetry, onClose }: DeleteTreeDialogProps) => {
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
  const findAgain = <><Button onClick={onClose}>{text('close')}</Button><Button variant="primary" onClick={onRetry}>{text('findAgain')}</Button></>
  if (state.stage === 'not-found') return <Dialog title={text('couldNotDelete', { title })} description={`${text('couldNotFind')} ${state.message}`} onClose={onClose} actions={findAgain} />
  if (state.stage === 'failed') return <Dialog title={text('couldNotDelete', { title })} description={state.message ?? text('notReached')} onClose={onClose} actions={close} />
  if (state.stage === 'too-many') return <Dialog title={text('couldNotDelete', { title })} description={text('tooMany', { count: state.count, limit: state.limit })} onClose={onClose} actions={close} />
  if (state.stage === 'changed') return <Dialog title={text('couldNotDelete', { title })} description={text('changedSince')} onClose={onClose} actions={findAgain} />
  if (state.stage === 'unknown') return <Dialog title={text('couldNotDelete', { title })} description={text('unknownOutcome', { title })} onClose={onClose} actions={close} />
  if (state.stage === 'circular') {
    return (
      <Dialog title={text('couldNotDelete', { title })} description={text('circular')} onClose={onClose} actions={close}>
        <ul>
          {state.records.map((record) => (
            <li key={record.id}>
              <LinkRow to={{ kind: 'record', resource: record.resource, key: record.parts.length === 1 ? record.parts[0]! : record.parts }} label={label(record)} trailing={singular(record.resource)} onClick={(event: MouseEvent) => inApp(event) && onClose()} />
            </li>
          ))}
        </ul>
      </Dialog>
    )
  }
  if (state.stage === 'refused') {
    return (
      <Dialog title={text('couldNotDelete', { title })} description={text('permissionErrors', { title })} onClose={onClose} actions={close}>
        <p className="text-muted-foreground">{text('nothingDeleted')}</p>
      </Dialog>
    )
  }
  const { records, checked, deleting = false, deleted = new Set<string>() } = state
  // Nothing points at it after all: the plain question
  if (records.length === 0) return <Dialog title={text('confirmTitle', { title })} description={text('confirmDescription', { noun, title })} onClose={deleting ? () => undefined : onClose} actions={<>{!deleting && cancel}{deleteButton(1, onConfirm, !deleting, deleting)}</>} />
  const all = records.every((record) => checked.has(record.id))
  const some = records.some((record) => checked.has(record.id))
  return (
    <Dialog title={heading} description={text('treeDescription', { noun })} onClose={deleting ? () => undefined : onClose} actions={<>{!deleting && cancel}{deleteButton(records.length + 1, onConfirm, all && !deleting, deleting)}</>}>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 px-0.5">
          <Checkbox checked={all} indeterminate={some && !all} disabled={deleting} label={text('selectAll')} onChange={() => onToggle(records.map((record) => record.id), !all)} />
          <span className="text-muted-foreground">{text('selectAll')}</span>
        </div>
        <Rows parent={rootId} byParent={grouped(records)} checked={checked} deleting={deleting} deleted={deleted} label={label} singular={singular} onToggle={onToggle} onClose={onClose} />
      </div>
    </Dialog>
  )
}
