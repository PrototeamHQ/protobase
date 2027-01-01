import { ArrowUpRight } from 'lucide-react'
import { useContext } from 'react'
import { Switch } from '../primitives/switch'
import { buttonClass } from '../primitives/button'
import { Input } from '../primitives/input'
import { Select } from '../primitives/select'
import { Choices } from '../primitives/choices'
import { Segmented } from '../primitives/segmented'
import type { FieldControl } from '@protobase/layout'
import { Textarea } from '../primitives/textarea'
import { cn } from '../lib/cn'
import { ShownValue } from './pages/field-value'
import { AppLink } from './use-app-address'
import { enumLabel, type AppAddress, type FieldModel, type FieldViewModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { RelationPicker } from './relation-picker'
import { RelationScan } from './relation-scan'
import { WithScan } from '../scan/with-scan'
import type { FormValue } from './relation-choices'
import { SensitiveField } from './sensitive-field'
import { sensitiveMark } from './session-recording/recording-options'
import { FileField } from './file-field'
import { MailSenderSelect } from '../mailbox/mail-sender-select'
import { fromDraft, isEditable, toFieldDraft } from '../live/field-values'
import { useShownEditor } from './field-types/shown-widget'
import { WidgetPart } from './field-types/widget-part'
import { humanize } from '../live/naming'
import { MarkdownEditor } from '../markdown/markdown-editor'
import { isMarkdown } from '../markdown/markdown-hint'
import { Html } from '../html/html'
import { isHtml } from '../html/html-hint'
import { numeric, numericInputProps } from './numeric-input'
import { contactFormat, contactInputProps } from '../live/contact-links'
import { text as appText } from './messages'
import { useChangeConfirm } from './change-confirm/use-change-confirm'
import { useChangeRules } from './change-rules/use-change-rules'
import { MetaContext } from '../data/meta-context'

export type FieldEditorProps = {
  field: FieldModel
  hints?: FieldViewModel
  /** Draft text, or a boolean for boolean fields. */
  value: unknown
  /** The stored value, for read-only display. */
  stored: unknown
  /** The name of the record a relation points at. */
  relationLabel?: string
  /** The record a relation value leads to. */
  relationTo?: AppAddress
  /**
   * A relation the user may change is chosen with a picker, and stays a link beside it to the record chosen; `form`
   * gives the values of the form it sits in, which the view's `choices` read.
   */
  relationPicker?: { target: ResourceModel; view: ViewModel | undefined; form?: FormValue }
  invalid?: boolean
  /** The user may not change this record: show values, not inputs. */
  locked?: boolean
  placeholder?: string
  /** For a sensitive field of a stored record: fetches its value, which the record does not carry. */
  reveal?: () => Promise<unknown>
  /** The resource the field belongs to: a file field uploads to it. */
  resource?: string
  /** The stored record the field is of: a file field's file opens on it in the viewer for its media type. */
  record?: Record<string, unknown>
  /** The text a url field's link shows instead of its address while nobody may change it. */
  linkText?: string
  /** How an enum or a boolean is offered instead of its usual control: `segmented`, side by side, a boolean as Yes and No. */
  control?: FieldControl
  /** A text typed in a plain monospace box, a sensitive one unmasked, never offered to save or check for spelling. */
  plain?: boolean
  onChange: (value: unknown) => void
}

// An enum's values side by side, in their labels, or a boolean as Yes and No
const SegmentedEditor = ({ field, hints, value, onChange }: Pick<FieldEditorProps, 'field' | 'hints' | 'value' | 'onChange'>) => {
  const label = hints?.label ?? humanize(field.name)
  if (field.type === 'boolean') {
    const options = [{ value: 'true' as const, label: appText('yes') }, { value: 'false' as const, label: appText('no') }]
    return <Segmented label={label} value={value === true ? 'true' : 'false'} options={options} onChange={(next) => onChange(next === 'true')} />
  }
  const options = (field.enumValues ?? []).map((option) => ({ value: option, label: enumLabel(option, hints?.valueLabels) }))
  return <Segmented label={label} value={String(value)} options={options} onChange={onChange} />
}

// An HTML field's preview shows its source sanitised, as its record page does
const htmlPreview = (source: string) => <Html source={source} />

const BuiltInEditor = ({ field, hints, value, stored, relationLabel, relationTo, relationPicker, invalid, locked, placeholder, reveal, resource, record, linkText, control, plain, onChange }: FieldEditorProps) => {
  if (plain && field.type === 'text' && !locked && !field.readOnly) {
    // A sensitive value still never goes into a session recording
    return (
      <div {...(field.sensitive && sensitiveMark)}>
        <Input invalid={invalid} className="font-mono" autoComplete="off" spellCheck={false} data-1p-ignore="" placeholder={placeholder} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)} />
      </div>
    )
  }
  if (field.type === 'file') return <FileField field={field} hints={hints} resource={resource ?? ''} record={record} value={value} locked={locked || !resource} invalid={invalid} onChange={onChange} />
  if (field.sensitive) return <SensitiveField field={field} hints={hints} value={value} reveal={reveal} locked={locked || field.readOnly} invalid={invalid} placeholder={placeholder} onChange={onChange} />
  if (field.type === 'relation' && relationPicker && !field.readOnly && !locked) {
    const records = {
      target: relationPicker.target,
      view: relationPicker.view,
      value: String(value),
      label: relationLabel,
      invalid,
      choices: hints?.choices,
      can: field.relation?.picks?.can,
      form: relationPicker.form,
      onChange: (next: string, label: string) => onChange({ key: next, label }),
    }
    const by = hints?.scan?.by
    const picker = by === undefined ? <RelationPicker {...records} /> : <RelationScan {...records} by={by} />
    if (!relationTo) return picker
    return (
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">{picker}</div>
        <AppLink to={relationTo} aria-label={appText('openLabel', { label: relationLabel ?? String(value) })} title={appText('open')} className={cn(buttonClass({ variant: 'ghost' }), 'w-8 px-0')}>
          <ArrowUpRight className="size-4" />
        </AppLink>
      </div>
    )
  }
  if (field.type === 'relation') {
    if (stored === null || stored === undefined || stored === '') return <div className="py-1.5"><ShownValue field={field} value={stored} hints={hints ?? {}} /></div>
    const label = relationLabel ?? String(stored)
    return <div className="py-1.5">{relationTo ? <AppLink to={relationTo} className="font-medium text-primary-text hover:underline">{label}</AppLink> : label}</div>
  }
  // A value nobody may change here reads as the record page shows it: at full contrast, in its badge, relative when the view says
  if ((!isEditable(field) || locked)) return <div className="min-w-0 break-words py-1.5 text-foreground"><ShownValue field={field} value={stored} hints={hints ?? {}} linkText={linkText} /></div>
  if (control === 'segmented' && (field.type === 'boolean' || field.type === 'enum')) return <SegmentedEditor field={field} hints={hints} value={value} onChange={onChange} />
  if (field.type === 'boolean') return <Switch checked={Boolean(value)} onChange={onChange} label={hints?.label ?? humanize(field.name)} />
  const multiline = Boolean(hints?.multiline) && field.type === 'text'
  if (isMarkdown(field, hints)) return <MarkdownEditor label={hints?.label ?? humanize(field.name)} invalid={invalid} placeholder={placeholder} value={String(value)} onChange={onChange} />
  if (isHtml(field, hints)) return <MarkdownEditor label={hints?.label ?? humanize(field.name)} invalid={invalid} placeholder={placeholder} value={String(value)} onChange={onChange} preview={htmlPreview} />
  if (field.type === 'mail_sender') return <MailSenderSelect field={field} value={value} invalid={invalid} onChange={onChange} />
  if (field.type === 'enum' && hints?.valueDescriptions) {
    // Values that say what they mean are offered as cards, each with its line
    const options = (field.enumValues ?? []).map((option) => ({ value: option, label: enumLabel(option, hints.valueLabels), ...(hints.valueDescriptions?.[option] && { description: hints.valueDescriptions[option] }) }))
    return <Choices name={field.name} label={hints.label ?? humanize(field.name)} options={options} value={String(value)} onChange={onChange} />
  }
  if (field.type === 'enum') {
    return (
      <Select invalid={invalid} value={String(value)} onChange={(event) => onChange(event.target.value)}>
        {value === '' && <option value="">{appText('choose')}</option>}
        {(field.enumValues ?? []).map((option) => (
          <option key={option} value={option}>
            {enumLabel(option, hints?.valueLabels)}
          </option>
        ))}
      </Select>
    )
  }
  return (
    <WithScan on={hints?.scan !== undefined && field.type === 'text'} lines={multiline} value={value} onScan={onChange}>
      {multiline ? (
        <Textarea invalid={invalid} placeholder={placeholder} value={String(value)} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <Input
          invalid={invalid}
          leading={hints?.prefix ? <span>{hints.prefix}</span> : undefined}
          trailing={hints?.suffix ? <span>{hints.suffix.trim()}</span> : undefined}
          placeholder={placeholder}
          className={cn(numeric.has(field.type) && 'text-right tabular-nums')}
          {...numericInputProps(field.type)}
          {...contactInputProps(field.type === 'text' ? contactFormat(hints) : undefined)}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </WithScan>
  )
}

/**
 * Whether the form shows the field as a value, with no control for its label to name: a relation the user may change is
 * chosen with a picker, and a sensitive or file field keeps its own control.
 */
export const showsValue = (field: FieldModel, hints: FieldViewModel | undefined, locked: boolean, picker: boolean) => {
  if (field.sensitive || field.type === 'file') return false
  if (locked || field.readOnly) return true
  if (field.type === 'relation') return !picker
  return !isEditable(field, hints)
}

const ChosenEditor = (props: FieldEditorProps) => {
  const { field, hints, value, stored, invalid, locked, onChange } = props
  const shown = useShownEditor(field, hints)
  const builtIn = <BuiltInEditor {...props} />
  if (!shown) return builtIn
  if (locked || !isEditable(field, hints)) return <WidgetPart shown={shown} part="display" field={field} value={stored} fallback={builtIn} />
  // A file is uploaded and a relation chosen as the app does it; their field types only show them.
  if (field.type === 'file' || field.type === 'relation') return builtIn
  return <WidgetPart shown={shown} part="editor" field={field} value={fromDraft(field, value)} invalid={Boolean(invalid)} onChange={(next) => onChange(toFieldDraft(field, next))} fallback={builtIn} />
}

/**
 * A field on a form: its field type's editor when the view chooses one that has an editor and the field may change,
 * its display when it may not, and the built-in input or value otherwise, and when the field type throws. A field with
 * `.confirm()` asks its question before its value first changes, and its change rules (`.onChange([...])`) follow.
 */
export const FieldEditor = (props: FieldEditorProps) => {
  // A change rule's dialog asks for the record's other fields with this same editor, in their own hints
  const views = useContext(MetaContext)?.views
  const hintsOf = (name: string) => (props.resource === undefined ? undefined : views?.[props.resource]?.fields[name])
  const rules = useChangeRules({ field: props.field, ...(props.hints && { hints: props.hints }), onChange: props.onChange, editor: FieldEditor, hintsOf })
  const confirm = useChangeConfirm({ ...props, onChange: rules.onChange })
  return (
    <>
      <ChosenEditor {...props} onChange={confirm.onChange} />
      {confirm.dialog}
      {rules.dialog}
    </>
  )
}
