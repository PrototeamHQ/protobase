import { useMutation } from '@tanstack/react-query'
import { Camera, FileText } from 'lucide-react'
import { useContext, useRef, useState, type DragEvent } from 'react'
import type { FieldModel, FieldViewModel } from '@protobase/schema'
import { useClient } from '../data/api-provider'
import { cn } from '../lib/cn'
import { FileImage } from '../live/file-image'
import { acceptOf, fileShown, isFileDraft, formatSize, isPreviewable, shownImage, type FileDraft } from '../live/file-values'
import { humanize } from '../live/naming'
import { Button } from '../primitives/button'
import { useRecordForm } from './create/record-form'
import { ErrorBanner } from './error-banner'
import { text as appText } from './messages'
import { FileLink } from './file-viewers/file-link'
import { useFileFieldTexts } from './file-field-texts'
import { MetaContext } from '../data/meta-context'
import { SignatureField } from './signature/signature-field'

export type FileFieldProps = {
  field: FieldModel
  hints?: FieldViewModel
  /** The resource the field belongs to, which the upload goes to. */
  resource: string
  /** The stored record the field is of, which a stored file opens on in the viewer for its media type. */
  record?: Record<string, unknown>
  /** The stored file object, a `FileDraft` after an upload, or null. */
  value: unknown
  locked?: boolean
  invalid?: boolean
  onChange: (value: unknown) => void
}

const Thumbnail = ({ value }: { value: unknown }) => {
  const image = shownImage(value, { width: 40, height: 40 })
  return image ? (
    <FileImage image={image} className="size-10 shrink-0 rounded border border-border object-cover" />
  ) : (
    <span className="flex size-10 shrink-0 items-center justify-center rounded border border-border bg-muted text-muted-foreground">
      <FileText className="size-4" />
    </span>
  )
}

/** The file as it is: thumbnail or icon, name (a link while it has a URL), type and size, and what the server corrected. */
const FileSummary = ({ value, field, resource, record }: { value: unknown; field: string; resource: string; record?: Record<string, unknown> }) => {
  // A public form draws outside MetaGate, with no models: its file then links to its download
  const model = useContext(MetaContext)?.resources[resource]
  const shown = fileShown(value)
  if (!shown) return <div className="py-1.5 text-muted-foreground">—</div>
  if ('missing' in shown) return <div className="py-1.5 text-danger-text">{appText('fileMissing')}</div>
  const url = 'url' in shown ? shown.url : undefined
  const corrected = 'corrected' in shown ? shown.corrected : undefined
  return (
    <div className="flex min-w-0 items-center gap-3 py-1">
      <Thumbnail value={value} />
      <div className="min-w-0">
        {url && !url.startsWith('blob:') ? (
          <FileLink field={field} model={model} record={isFileDraft(value) ? undefined : record} name={shown.name} url={url} className="block truncate font-medium text-primary-text hover:underline" />
        ) : (
          <span className="block truncate font-medium">{shown.name}</span>
        )}
        <span className="block truncate text-xs text-muted-foreground">
          {shown.type}
          {shown.size !== undefined && ` · ${formatSize(shown.size)}`}
          {corrected && ` · sent as ${corrected.from}`}
        </span>
      </div>
    </div>
  )
}

/**
 * A file field: drop a file or choose one, and it uploads at once with progress; Save then stores it with the record.
 * The type shown is the one the server detected, so a `photo.png` that is a JPEG says so.
 */
export const FileField = ({ field, hints, resource, record, value, locked, invalid, onChange }: FileFieldProps) => {
  const client = useClient()
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | undefined>()
  const [dragging, setDragging] = useState(false)
  const label = hints?.label ?? humanize(field.name)
  const texts = useFileFieldTexts(field, label)
  const camera = useRef<HTMLInputElement>(null)
  // Told as the upload goes, not as this draws it: the form may draw the field in another place meanwhile
  const form = useRecordForm()
  const upload = useMutation({
    onMutate: () => form?.onUpload?.(field.name, 'running'),
    onError: () => form?.onUpload?.(field.name, 'failed'),
    mutationFn: async (file: File) => {
      setProgress(0)
      const uploaded = await client.upload(resource, field.name, file, { onProgress: (sent, total) => setProgress(total > 0 ? sent / total : 0) })
      return { uploaded, ...(isPreviewable(uploaded.file.type) && { preview: URL.createObjectURL(file) }) } satisfies FileDraft
    },
    onSuccess: (draft) => {
      form?.onUpload?.(field.name, undefined)
      onChange(draft)
    },
    onSettled: () => setProgress(undefined),
  })

  if (locked || field.readOnly) return <FileSummary value={value} field={field.name} resource={resource} record={record} />

  const choose = (files: FileList | null) => {
    const file = files?.[0]
    if (file) upload.mutate(file)
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    choose(event.dataTransfer.files)
  }
  // A capture field's camera input opens the camera on phones; its picker then offers the photos taken before
  const picker = (
    <>
      <input ref={input} type="file" hidden accept={acceptOf(field)} capture={texts.camera ? undefined : field.file?.capture} aria-label={texts.chooseFor} onChange={(event) => choose(event.target.files)} />
      {texts.camera && <input ref={camera} type="file" hidden accept={acceptOf(field)} capture={field.file?.capture} aria-label={texts.camera.takeFor} onChange={(event) => choose(event.target.files)} />}
    </>
  )
  const giveUp = () => {
    upload.reset()
    form?.onUpload?.(field.name, undefined)
  }
  const failed = form?.uploads?.get(field.name) === 'failed'
  const error = (upload.error || failed) && (
    <div className="mt-2 flex flex-col items-start gap-2">
      {upload.error && <ErrorBanner title={appText('notUploaded')} error={upload.error} />}
      {/* In a form that waits for it, going on without the file is said by taking it out */}
      {failed && <Button size="sm" variant="ghost" aria-invalid={invalid || undefined} onClick={giveUp}>{appText('remove')}</Button>}
    </div>
  )

  if (upload.isPending || form?.uploads?.get(field.name) === 'running') {
    return (
      <div className="py-1.5" role="status" aria-label={appText('uploadingLabel', { label })} tabIndex={invalid ? -1 : undefined} aria-invalid={invalid || undefined}>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
        </div>
        <span className="text-xs text-muted-foreground">{appText('uploading', { percent: Math.round((progress ?? 0) * 100) })}</span>
      </div>
    )
  }

  if (field.file?.signature) {
    return (
      <div>
        <SignatureField label={label} value={value} invalid={invalid} onSigned={(drawing) => upload.mutate(drawing)} {...(field.nullable && { onRemove: () => onChange(null) })} />
        {error}
      </div>
    )
  }

  if (fileShown(value)) {
    return (
      <div>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1"><FileSummary value={value} field={field.name} resource={resource} record={record} /></div>
          {texts.camera && <Button size="sm" onClick={() => camera.current?.click()}>{texts.camera.retake}</Button>}
          <Button size="sm" variant={texts.camera ? 'ghost' : undefined} onClick={() => input.current?.click()}>{texts.replace}</Button>
          {field.nullable && <Button size="sm" variant="ghost" onClick={() => onChange(null)}>{appText('remove')}</Button>}
        </div>
        {picker}
        {error}
      </div>
    )
  }

  return (
    <div>
      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={cn(
          'flex items-center gap-3 rounded-md border border-dashed px-3 py-2.5 text-muted-foreground',
          dragging ? 'border-primary bg-primary/5' : invalid ? 'border-danger' : 'border-border-strong',
        )}
      >
        {texts.dropIcon && <texts.dropIcon className="size-4 shrink-0" />}
        <span className="flex-1">{texts.drop}</span>
        {texts.camera && (
          <Button size="sm" onClick={() => camera.current?.click()}>
            <Camera className="size-3.5" />
            {texts.camera.take}
          </Button>
        )}
        <Button size="sm" variant={texts.camera ? 'ghost' : undefined} onClick={() => input.current?.click()}>
          {!texts.camera && <texts.icon className="size-3.5" />}
          {texts.choose}
        </Button>
      </div>
      {picker}
      {error}
    </div>
  )
}
