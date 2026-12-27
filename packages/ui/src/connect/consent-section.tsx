import { useEffect, useState } from 'react'
import { useClient } from '../data/api-provider'
import { messages } from '../locale/messages'
import { Checkbox } from '../primitives/checkbox'
import { Spinner } from '../primitives/spinner'

const text = messages('connect')

type Option = { value: string; label: string; description?: string }
type Section = { title: string; options: Option[] }

const validSection = (section: Section) =>
  typeof section?.title === 'string' && Array.isArray(section.options) &&
  section.options.every((item) => typeof item?.value === 'string' && typeof item.label === 'string' && (item.description === undefined || typeof item.description === 'string')) &&
  new Set(section.options.map((item) => item.value)).size === section.options.length

type Props = { name: string; disabled: boolean; values: string[] | undefined; onChange: (values: string[] | undefined) => void }

/** The app's choices for this request. Only a successful read makes even an empty selection an answer. */
export const ConsentSection = ({ name, disabled, values, onChange }: Props) => {
  const client = useClient()
  const [section, setSection] = useState<Section | null>()
  useEffect(() => {
    let current = true
    onChange(undefined)
    setSection(undefined)
    client.invoke<Section>(name, { method: 'GET', cache: 'no-store' }).then((result) => {
      if (!current) return
      if (!validSection(result)) return setSection(null)
      setSection(result)
      onChange([])
    }, () => {
      if (current) setSection(null)
    })
    return () => { current = false }
  }, [client, name, onChange])

  if (section === null) return <p role="alert" className="mt-4 text-danger-text">{text('choicesFailed')}</p>
  if (!section || !values) return <div role="status" className="mt-4 flex items-center gap-2 text-muted-foreground"><Spinner />{text('loadingChoices')}</div>
  const { title, options } = section
  const selected = new Set(values)
  return (
    <fieldset className="mt-4 min-w-0 space-y-3 border-t pt-3 [overflow-wrap:anywhere]">
      <legend className="float-left mb-3 w-full font-medium">{title}</legend>
      {options.length > 0 && (
        <label className="flex clear-both items-center gap-3">
          <Checkbox checked={values.length === options.length} indeterminate={values.length > 0 && values.length < options.length} disabled={disabled}
            onChange={(checked) => onChange(checked ? options.map(({ value }) => value) : [])} label={text('selectAll')} />
          {text('selectAll')}
        </label>
      )}
      {options.map(({ value, label, description }) => (
        <label key={value} className="flex items-start gap-3">
          <Checkbox checked={selected.has(value)} disabled={disabled} label={label} className="mt-0.5"
            onChange={(checked) => onChange(checked ? [...values, value] : values.filter((item) => item !== value))} />
          <span>
            {label}
            {description && <span className="block text-sm text-muted-foreground">{description}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  )
}
