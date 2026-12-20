import type { ReactNode, Ref } from 'react'
import type { PageWidth } from '@protobase/schema'
import { cn } from '../../lib/cn'
import { Field, Section } from '../../record-view'
import { Form } from './form'
import { text } from './messages'

export type CreateFormField = { name: string; label: string; help?: string; required?: boolean; error?: string; wide?: boolean; editor: ReactNode }

export type CreateFormSection = { title: string; help?: string; fields: CreateFormField[] }

export type CreateFormFrameProps = {
  noun: string
  collection: string
  /** The heading, "New <noun>" by default. */
  title?: string
  /** The submit button's label, "Create <noun>" by default. */
  submit?: string
  /** As wide as the view's record page: a centred column when omitted, or the content pane's `full` width. */
  width?: PageWidth
  saving: boolean
  /** A failure that belongs to no field. */
  message?: string
  /** The failure's title, "Not created" by default. */
  errorTitle?: string
  onSubmit: () => void
  /** Cancel, beside the submit button; none without it. */
  onCancel?: () => void
  ref?: Ref<HTMLFormElement>
  /** The form's sections. */
  children: ReactNode
}

/** "New <thing>" around what the form asks: the heading, Create and Cancel, and a failure that belongs to no field. */
export const CreateFormFrame = ({ noun, collection, title, submit, width, saving, message, errorTitle, onSubmit, onCancel, ref, children }: CreateFormFrameProps) => (
  <Form
    ref={ref}
    title={title ?? text('title', { noun })}
    eyebrow={collection}
    width={width}
    submit={submit ?? text('submit', { noun })}
    saving={saving}
    error={message ? new Error(message) : undefined}
    errorTitle={errorTitle ?? text('notCreated')}
    onSubmit={onSubmit}
    {...(onCancel && { onCancel })}
  >
    {children}
  </Form>
)

export type FormSectionProps = { title: string; help?: string; columns?: 1 | 2; children: ReactNode }

/** A titled part of a form, its fields two beside each other on a wide screen, one under the other on a phone, or always with `columns` 1. */
export const FormSection = ({ title, help, columns = 2, children }: FormSectionProps) => (
  <Section title={title} help={help}>
    <div className={cn('grid grid-cols-1 gap-x-6 gap-y-5', columns === 2 && 'sm:grid-cols-2')}>{children}</div>
  </Section>
)

export type CreateRecordFormProps = Omit<CreateFormFrameProps, 'children' | 'title' | 'submit'> & { sections: CreateFormSection[] }

/** The presentation of "New <thing>": the view's sections, each field with its editor, and Create or Cancel. */
export const CreateRecordForm = ({ sections, ...frame }: CreateRecordFormProps) => (
  <CreateFormFrame {...frame}>
    {sections.map((section) => (
      <FormSection key={section.title} title={section.title} help={section.help}>
        {section.fields.map((field) => (
          <Field key={field.name} name={field.name} label={field.label} required={field.required} help={field.help} error={field.error} wide={field.wide}>
            {field.editor}
          </Field>
        ))}
      </FormSection>
    ))}
  </CreateFormFrame>
)
