import { defaultFormPage, walkTree, type LayoutNode } from '@protobase/layout'
import type { PublicForm } from '@protobase/client'

/** The form's tree, as its page draws it: its own layout, or its questions one under another. */
export const formTree = ({ view, fields }: Pick<PublicForm, 'view' | 'fields'>): LayoutNode => (view.createPage as LayoutNode | undefined) ?? defaultFormPage(fields)

/** Whether a form asks something on a picture, which gets the width its fields need to sit on it. */
export const holdsPicture = (form: Pick<PublicForm, 'view' | 'fields'>) => {
  let found = false
  walkTree(formTree(form), (node) => void (!node.custom && node.type === 'ImageOverlay' && (found = true)))
  return found
}
