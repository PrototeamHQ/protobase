import type { SectionProps } from '@protobase/layout'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { FormSection } from '../create-record-form'

/** A titled part of a form, its fields two beside each other on a wide screen, as the create form's sections are. */
export const SectionBlock = ({ node, children, className }: BlockProps) => {
  const { title, help, columns } = propsOf<SectionProps>(node)
  const section = (
    <FormSection title={String(title)} {...(typeof help === 'string' && { help })} {...(columns !== undefined && { columns })}>
      {children}
    </FormSection>
  )
  return className === undefined ? section : <div data-form-section className={className}>{section}</div>
}
