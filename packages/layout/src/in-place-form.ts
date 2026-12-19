import { defineBlock } from './create-node'
import type { LayoutValue } from './node'

/**
 * A form that creates a record where it is drawn, such as in a focus page's panel, so a record is made beside what it
 * belongs to: the `fields` of the view's create form, its failure and a submit button. It starts empty again once the
 * record is made.
 */
export type InPlaceFormProps = {
  /** The submit button's label. */
  submit: string
  fields: string[]
  /** Default: the resource of the record around it. */
  resource?: string
  /** Values sent with every create, such as the record around it's key: `{ task_id: '{{id}}' }`. */
  values?: Record<string, LayoutValue>
}

export const InPlaceForm = defineBlock<InPlaceFormProps>('InPlaceForm', false)
