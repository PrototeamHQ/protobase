import type { ResourcePermissions } from '@protobase/client'
import type { ViewModel } from '@protobase/schema'
import { can } from '../permissions'

/** Whether the view's create form posts to a function instead of creating, as `/meta` serves it to the caller. */
export const createCalls = (view: ViewModel | undefined) => {
  const tree = view?.createPage as { props?: Record<string, unknown> } | undefined
  return typeof tree?.props?.call === 'string'
}

/**
 * Whether the list offers New: a view's create page to whoever `/meta` gives that page, whatever the resource's access
 * says; a create form that posts to a function to whoever `/meta` gives it; the create form to whoever may create records.
 */
export const createOffered = (view: ViewModel | undefined, pages: Readonly<Record<string, unknown>>, permissions: ResourcePermissions) =>
  view?.create ? Object.hasOwn(pages, view.create.page) : createCalls(view) || can(permissions, 'create')
