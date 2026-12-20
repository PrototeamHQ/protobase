import { useMutation } from '@tanstack/react-query'
import { useId } from 'react'
import type { FileInputProps } from '@protobase/layout'
import { useResourceClient } from '../../../data/api-provider'
import { FileInput } from '../../../primitives/file-input'
import { Spinner } from '../../../primitives/spinner'
import { ErrorBanner } from '../../error-banner'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { RecordScope } from '../../pages/record-scope'
import { FormFileInput } from '../../page-form/form-file-input'
import { useKeptFiles } from '../../page-form/kept-files'
import { useCreateSession } from '../create-session'
import { useRecordForm } from '../record-form'
import { answerValues } from './answer-values'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * A file the person picks, sent as it is to an API function; its answer is `@data.<name>`, its `values` fill the form's
 * fields, and the children draw with the answer as their record, to preview what the file holds. In a page's form, the
 * form keeps the file and sends it on (`FormFileInput`).
 */
export const FileInputBlock = (props: BlockProps) => (useKeptFiles() ? <FormFileInput {...props} /> : <CreateFileInput {...props} />)

const CreateFileInput = ({ node, children, className }: BlockProps) => {
  const id = useId()
  const session = useCreateSession()
  const form = useRecordForm()
  const { name, function: called, label, help, accept } = propsOf<FileInputProps>(node)
  const client = useResourceClient(session?.resource ?? '')
  const read = useMutation({
    mutationFn: (file: File) => client.invoke<unknown>(called, { raw: file }),
    onSuccess: (answer) => {
      form?.answered(name, answer)
      form?.fill(answerValues(answer))
    },
  })
  if (!session || !form) return <Problem>{text('outsideCreate', { type: 'FileInput' })}</Problem>
  const answer = form.data[name]
  return (
    <div className={className ?? 'flex flex-col gap-3 py-6'}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="font-medium">
          {shown(label)}
        </label>
        <FileInput
          id={id}
          {...(accept !== undefined && { accept })}
          disabled={read.isPending}
          onChange={(event) => {
            const chosen = event.target.files?.[0]
            if (chosen) read.mutate(chosen)
          }}
        />
        {shown(help) && <p className="text-xs text-muted-foreground">{shown(help)}</p>}
      </div>
      {read.isPending && (
        <p className="flex items-center gap-2 text-muted-foreground" role="status">
          <Spinner className="size-3.5" />
          {text('readingFile')}
        </p>
      )}
      {read.error && <ErrorBanner title={text('fileNotRead')} error={read.error} />}
      {answer !== undefined && children.length > 0 && (
        <div className="flex flex-col gap-3">
          <RecordScope value={{ item: answer }}>{children}</RecordScope>
        </div>
      )}
    </div>
  )
}
