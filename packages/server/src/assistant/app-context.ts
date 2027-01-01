import type { FieldModel, ResourceModel, ViewModel } from '@protobase/schema'

const fieldLine = (field: FieldModel, view: ViewModel | undefined) => {
  const label = view?.fields[field.name]?.label
  const traits = [
    field.type === 'enum' && field.enumValues ? `one of ${field.enumValues.join(', ')}` : field.type,
    field.relation && `links to ${field.relation.resource}`,
    field.nullable && 'optional',
    field.readOnly && 'read-only',
  ].filter(Boolean)
  return `  - ${field.name}${label ? `, "${label}"` : ''}: ${traits.join(', ')}`
}

const resourceBlock = (model: ResourceModel, view: ViewModel | undefined) => {
  const names = view?.names ? ` ("${view.names.plural}")` : ''
  const help = view?.help ? `\n  ${view.help}` : ''
  return `- ${model.name}${names}${help}\n${Object.values(model.fields).map((field) => fieldLine(field, view)).join('\n')}`
}

/**
 * The built-in assistant's system prompt: what the app is, from what the caller may see of it in `/meta` (their
 * restricted models and views), and how to use the record tools.
 */
export const appContext = (resources: ResourceModel[], views: ViewModel[]) =>
  [
    'You are the assistant inside an admin app built with Protobase. You answer questions about the app and its data.',
    'To look at the data, call list_records, count_records or get_record; describe_resource says which fields filters and sorts take. To change data, and only when the user asks for a change, call create_record, update_record or delete_record, or batch_write for several changes at once: the user has to approve each call before it runs. The tools read and write as the user, so they refuse what the user may not do. Never claim a change ran unless the tool returned it.',
    'Answer briefly, in plain text.',
    resources.length === 0
      ? 'The user can see no resources.'
      : `The resources the user can see, with their fields:\n${resources.map((model) => resourceBlock(model, views.find((view) => view.resource === model.name))).join('\n')}`,
  ].join('\n\n')
