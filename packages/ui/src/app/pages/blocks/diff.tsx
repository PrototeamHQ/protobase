import type { DiffProps } from '@protobase/layout'
import { DiffNoteView, DiffView } from '../../../diff-view/diff-view'
import { noteAt } from '../../../diff-view/notes'
import { parsePatch } from '../../../diff-view/patch'
import { cn } from '../../../lib/cn'
import { Skeleton } from '../../../primitives/skeleton'
import { useLayoutList } from '../layout-list'
import { useScopedPathValue } from '../use-path-value'
import { propsOf, type BlockProps } from './block-props'
import { noteOf, notesByFile } from './diff-notes'

/**
 * A stored unified patch, each file drawn by `DiffView`; text that is no patch as it is, `emptyText` for an empty field.
 * With `notes`, the records of the list around it are drawn under the lines they are at, and those of a file the patch
 * does not hold after its files.
 */
export const DiffBlock = ({ node, className }: BlockProps) => {
  const { source, emptyText, notes } = propsOf<DiffProps>(node)
  const read = useScopedPathValue(source)
  const list = useLayoutList()
  if (read.state === 'missing') return null
  if (read.state === 'loading') return <Skeleton className={cn('h-24 w-full', className)} />
  if (read.value === null || read.value === undefined || read.value === '') return emptyText ? <p className={cn('text-sm text-muted-foreground', className)}>{emptyText}</p> : null
  const text = String(read.value)
  const files = parsePatch(text)
  if (!files) return <pre className={cn('overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-border bg-background p-3 font-mono text-[0.6875rem] leading-[18px]', className)}>{text}</pre>
  const placed = notesByFile(files, notes && list?.model ? list.items.map((item) => noteOf(notes, item as Record<string, unknown>)) : [])
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {files.map((file, index) => (
        <DiffView key={`${index}-${file.path}`} source={file.lines} path={file.path} split notes={placed.files[index]} className="rounded-md border border-border" />
      ))}
      {placed.others.map((note, index) => (
        <DiffNoteView key={index} note={note} at={noteAt(note.path, note)} className="rounded-md border" />
      ))}
    </div>
  )
}
