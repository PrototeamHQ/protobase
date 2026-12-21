import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useId, useLayoutEffect, useMemo, useState } from 'react'
import type { FileInputProps } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useClient } from '../../data/api-provider'
import { FileInput } from '../../primitives/file-input'
import { Spinner } from '../../primitives/spinner'
import { text } from '../create/messages'
import { errorText, failureErrors } from '../dialogs/form-errors'
import { useAppTexts } from '../pages/app-texts'
import { useFlowForm } from '../dialogs/flow-form'
import { filledValue, useValueScope } from '../dialogs/form-scope'
import { queryText } from '../dialogs/flow-steps'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { ReadData } from '../pages/read-data'
import { RecordScope } from '../pages/record-scope'
import { useKeptFiles } from './kept-files'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * A `FileInput` in a page's form: the form keeps the file picked, which it reads with `function` and `query`, again
 * whenever the query's values change, such as another sheet picked under it; its answer is `@data.<name>` and the record
 * its children draw in. The form posts the file to `send` once its call answered.
 */
export const FormFileInput = ({ node, children, className }: BlockProps) => {
  const id = useId()
  const form = useFlowForm()
  const kept = useKeptFiles()
  const client = useClient()
  const scope = useValueScope()
  const { name, function: called, label, help, accept, query = {}, required, send, failure, keepsPreview, readingText } = propsOf<FileInputProps>(node)
  const texts = useAppTexts()
  // Each file picked has its own number, so a read is the read of one file
  const [picked, setPicked] = useState<{ file: File; at: number }>()
  const filled = useMemo(() => queryText(Object.fromEntries(Object.entries(query).map(([key, value]) => [key, filledValue(scope, value, wholePlaceholder)]))), [JSON.stringify(query), scope])
  const read = useQuery({
    queryKey: ['kept-file', id, picked?.at, called, filled],
    queryFn: () => client.invoke<unknown>(called, { method: 'POST', raw: picked!.file, query: filled }),
    enabled: picked !== undefined,
    placeholderData: keepPreviousData,
    retry: false,
    gcTime: 0,
  })
  const answer = read.isPlaceholderData ? undefined : read.data

  // The form keeps the file, and waits for it when it is required
  useEffect(() => {
    kept?.keep(name, { file: picked?.file, required: required === true, ...(send && { send }) })
    return () => kept?.keep(name, undefined)
  }, [kept, name, picked, required, JSON.stringify(send)])
  const answered = form?.answered
  const readFailed = form?.readFailed
  const reading = form?.reading
  useLayoutEffect(() => {
    if (answer !== undefined && !read.error) answered?.(name, answer)
  }, [answered, name, answer, read.error])
  // A refusal it says under itself is not the form's to show too, though it holds the form's button as any read's does
  const own = failure === 'line'
  useLayoutEffect(() => {
    readFailed?.(name, read.error ? failureErrors(read.error) : [], { said: own })
  }, [readFailed, name, read.error, own])
  const refused = own && read.error && !read.isFetching ? failureErrors(read.error).map((error) => errorText(error, texts)).join(' ') : undefined
  const busy = read.isFetching || read.isPlaceholderData
  useLayoutEffect(() => {
    reading?.(name, busy)
  }, [reading, name, busy])
  useLayoutEffect(
    () => () => {
      reading?.(name, false)
      readFailed?.(name, [])
    },
    [reading, readFailed, name],
  )

  return (
    <div className={className ?? 'flex flex-col gap-3'}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="font-medium">
          {shown(label)}
        </label>
        <FileInput
          id={id}
          {...(accept !== undefined && { accept })}
          disabled={read.isFetching}
          onChange={(event) => {
            const chosen = event.target.files?.[0]
            if (chosen) setPicked((current) => ({ file: chosen, at: (current?.at ?? 0) + 1 }))
          }}
        />
        {shown(help) && <p className="text-xs text-muted-foreground">{shown(help)}</p>}
      </div>
      {read.isFetching && (
        <p className="flex items-center gap-2 text-muted-foreground" role="status">
          <Spinner className="size-3.5" />
          {readingText ?? text('readingFile')}
        </p>
      )}
      {refused !== undefined && (
        <p role="alert" className="text-body text-danger-text">
          {refused}
        </p>
      )}
      {read.data !== undefined && children.length > 0 && refused === undefined && !(keepsPreview === false && read.isFetching) && (
        <div className="flex flex-col gap-3" aria-busy={read.isFetching}>
          <RecordScope value={{ item: read.data }} keepsRecord>
            <ReadData answers={{ [name]: read.data }}>{children}</ReadData>
          </RecordScope>
        </div>
      )}
    </div>
  )
}
