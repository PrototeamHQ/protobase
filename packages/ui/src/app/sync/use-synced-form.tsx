import type { ReactNode } from 'react'
import type { ResourceModel } from '@protobase/schema'
import { useAuth } from '../../auth'
import { asInput, type RecordEditor } from '../use-record-editor'
import { ErrorBanner } from '../error-banner'
import { text } from './messages'
import { SyncMark, type SyncChoice } from './sync-mark'
import { isOpen, useRecordSync } from './use-record-sync'
import { useSides } from './use-sides'
import { unsentText } from './what-happened'

type SyncedFormInput = {
  model: ResourceModel
  recordKey: string
  /** Whether what the other system lacks is looked up, as for a record that has loaded. */
  enabled: boolean
  editor: RecordEditor
  /** Whether the record's form shows, rather than the record as it is read. */
  inForm: boolean
  /** Whether the reader may change a field. */
  mayEdit: (name: string) => boolean
  label: (name: string) => string
  /** A value as the page shows the field's; empty for none. */
  show: (name: string, value: unknown) => string
}

/**
 * The record's form with what the system it is synced with does not have yet. Whoever made a change that waits for a
 * person has it in the form as if it is about to be saved, and may show the other side's value there instead; Save
 * applies what the form shows. Anyone else sees a sign beside the field that says what happened.
 */
export const useSyncedForm = ({ model, recordKey, enabled, editor, inForm, mayEdit, label, show }: SyncedFormInput) => {
  const { state: auth } = useAuth()
  const { source, held, inSource, items, settle } = useRecordSync(model, recordKey, enabled)
  const { sideOf, choose, reset } = useSides(items)
  const isYours = (name: string) => auth.kind === 'signed-in' && items.get(name)?.changed_by?.id === auth.user.id
  const isMine = (name: string) => inForm && items.has(name) && isOpen(items.get(name)!) && isYours(name) && mayEdit(name)
  const mine = [...items.keys()].filter(isMine)
  const waits = (name: string) => isMine(name) && !items.get(name)!.ignored
  const waiting = mine.filter(waits).map((name) => items.get(name)!)
  // A side is chosen with the sign, so without one, as once someone else settled the field, it is the author's again.
  const shown = (name: string) => (waits(name) ? sideOf(name) : 'mine')

  const mark = (name: string): ReactNode => {
    const item = items.get(name)
    if (!item || (isMine(name) && item.ignored)) return
    // Back at the author's value once it is settled or hidden: a side is only chosen while the sign is there.
    const settled = () => choose(name, 'mine')
    const choice: SyncChoice = {
      side: shown(name),
      onSide: (side) => choose(name, side),
      onRevert: () => settle.mutate({ keep: { [name]: 'theirs' } }, { onSuccess: () => { settled(); editor.useTheirs(name) } }),
      onIgnore: () => settle.mutate({ ignore: [name] }, { onSuccess: settled }),
    }
    return <SyncMark item={item} held={held} inSource={inSource && item.refusal !== 'gone'} source={source} label={label(name)} show={(value) => show(name, value)} canChoose={mayEdit(name)} settle={settle} you={isYours(name)} {...(isMine(name) && { choice })} />
  }

  // What waits for the person goes as the form shows it: theirs is sent again, or the other side's value stays.
  const save = async (onSaved: () => void) => {
    const others = mine.filter((name) => shown(name) === 'theirs')
    // A refused value that is corrected is a new change, which the save alone sends, or has wait if the source changed it too.
    const corrected = mine.filter((name) => items.get(name)!.state === 'failed' && !others.includes(name) && editor.isChanged(name))
    if (editor.dirtyBeside(others) && !(await editor.save(others))) return
    const left = mine.filter((name) => !corrected.includes(name))
    if (left.length === 0) return onSaved()
    settle.mutate({ keep: Object.fromEntries(left.map((name) => [name, others.includes(name) ? 'theirs' : 'ours'])) }, { onSuccess: () => { others.forEach(editor.useTheirs); onSaved() } })
  }

  return {
    /** What the form holds of a field: the draft, or what the other system has while that side is shown. */
    value: (name: string) => (shown(name) === 'theirs' ? asInput(model.fields[name]!, items.get(name)!.source_value) : editor.value(name)),
    change: (name: string, next: unknown) => {
      choose(name, 'mine')
      editor.change(name, next)
    },
    mark,
    /** Whether a field waits for the reader, who has it in the form. */
    waits,
    /** A change the other system does not have is as good as unsaved: Save sends it again. It is kept, so leaving loses nothing. */
    dirty: editor.dirty || mine.length > 0,
    saving: editor.saving || settle.isPending,
    save,
    /** Drops what the form holds beside the record: the draft, and each side shown. */
    discard: () => {
      reset()
      editor.discard()
    },
    notices: (
      <>
        {waiting.length > 0 && <div className="mt-4"><ErrorBanner messages={[unsentText(waiting, source)]} /></div>}
        {settle.error && <div className="mt-4"><ErrorBanner title={text('notSettled')} error={settle.error} /></div>}
      </>
    ),
  }
}
