import { SendHorizontal } from 'lucide-react'
import { useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { emptyDraft, MentionBox, mentionedGroups, mentionedIds, type MentionDraft, type MentionGroup, type MentionPeopleSearch } from '../mentions'
import { Button } from '../primitives/button'
import { carriesFiles, pastedFiles } from './composer-files'
import { canSend } from './composer-send'
import { text } from './messages'

export type ComposerProps = {
  /**
   * Gets the trimmed text, the ids of the people it mentions and the keys of the `groups` it mentions, each once. A send
   * that may fail returns a promise: the text stays in the box until it resolves `true`, so a refused message is still
   * there to send again.
   */
  onSend?: (text: string, mentions: string[], groups: string[]) => void | Promise<boolean>
  /** The other side is still answering: the text can be written but not sent. */
  busy?: boolean
  placeholder?: string
  inputRef?: Ref<HTMLTextAreaElement>
  /** Finds the people `@` lists by the name typed after it, such as a channel's members; without it, `@` is plain text. */
  searchPeople?: MentionPeopleSearch
  /** Named groups `@` lists above the people, such as `@here`, whose keys a message mentions as `@key`. */
  groups?: readonly MentionGroup[]
  /** Drawn inside the composer above the box, such as a tray of the files picked for the message. */
  attachments?: ReactNode
  /** Drawn left of the box, such as a button that picks files. */
  actions?: ReactNode
  /** Enter and the button send even with no text, `onSend('', [], [])`, such as when files are picked. */
  canSendEmpty?: boolean
  /** Gets the files pasted into the box or dropped on the composer; the composer itself uploads and sends nothing. A paste that holds text stays text. */
  onFiles?: (files: File[]) => void
  /** Gets the box's text each time the person changes it, such as to tell others they type. */
  onDraft?: (text: string) => void
}

/**
 * The text box under a chat, which grows with its text. Enter or the button sends the trimmed text and clears the box, once it is sent when `onSend` returns a promise;
 * Shift+Enter starts a new line; while the list of people to mention is open, Enter picks from it instead. With `canSendEmpty`,
 * such as while files are picked, it sends with no text too.
 */
export const Composer = ({ onSend, busy, placeholder, inputRef, searchPeople, groups = [], attachments, actions, canSendEmpty, onFiles, onDraft }: ComposerProps) => {
  const [draft, setDraft] = useState<MentionDraft>(emptyDraft)
  const edit = (next: MentionDraft) => {
    setDraft(next)
    onDraft?.(next.text)
  }
  const message = draft.text.trim()
  const sendable = canSend(message, { busy, canSendEmpty })
  const send = () => {
    if (!sendable) return
    const sent = onSend?.(message, mentionedIds(message, draft.picked), mentionedGroups(message, groups))
    if (!(sent instanceof Promise)) {
      setDraft(emptyDraft)
      return
    }
    // What was typed while it was on its way stays
    void sent.then((done) => {
      if (done) setDraft((current) => (current.text.trim() === message ? emptyDraft : current))
    })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter while an input method composes a word confirms the word, and Shift+Enter is a line break
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    send()
  }
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!onFiles) return
    const files = pastedFiles(event.clipboardData)
    if (files.length === 0) return
    event.preventDefault()
    onFiles(files)
  }
  // A drag of text goes on to the box as usual; only a drag of files is the composer's
  const onDragOver = (event: DragEvent<HTMLFormElement>) => {
    if (!onFiles || !carriesFiles(event.dataTransfer)) return
    event.preventDefault()
  }
  const onDrop = (event: DragEvent<HTMLFormElement>) => {
    if (!onFiles || !carriesFiles(event.dataTransfer)) return
    event.preventDefault()
    onFiles([...event.dataTransfer.files])
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {attachments && <div className="basis-full">{attachments}</div>}
      {actions}
      <div className="min-w-0 flex-1">
        <MentionBox ref={inputRef} rows={1} aria-label={text('message')} placeholder={placeholder} value={draft} onChange={edit} searchPeople={searchPeople} groups={groups} listAt="above" onKeyDown={onKeyDown} onPaste={onPaste} />
      </div>
      <Button type="submit" variant="primary" className="w-8 px-0" aria-label={text('send')} disabled={!sendable}>
        <SendHorizontal className="size-4" />
      </Button>
    </form>
  )
}
