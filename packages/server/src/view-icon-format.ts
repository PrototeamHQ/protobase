import type { ResourceModel, ViewModel } from '@protobase/schema'

/** What is wrong with the view's `icon` formats: one on a field that is no boolean, which only shows while true. */
export const iconFormatErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    const field = model.fields[name]
    if (hints.format !== 'icon' || !field || field.type === 'boolean') return []
    return [`format('icon') of "${name}" needs a boolean field, not ${field.type}`]
  })
