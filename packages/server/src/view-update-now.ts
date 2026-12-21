import type { ResourceModel, ViewModel } from '@protobase/schema'
import { nowFields } from '@protobase/schema/internal'

/** An update's `{{@now}}` writes a moment, so it sets only a timestamp field. */
export const updateNowErrors = (view: ViewModel, model: ResourceModel) =>
  view.actions.flatMap(({ name, run }) => {
    if (run?.kind !== 'update') return []
    return nowFields(run.values)
      .filter((field) => Object.hasOwn(model.fields, field) && model.fields[field]!.type !== 'timestamp')
      .map((field) => `action "${name}": set "${field}" is {{@now}}, which only a timestamp field takes`)
  })
