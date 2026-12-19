import type { ResourceModel } from '@protobase/schema'
import { readerFieldModel } from '@protobase/schema/internal'
import type { BuiltInReader } from '../../readers/built-in-readers'
import { claim, pluggedResource } from './claimed-names'
import type { LabeledContribution } from './server-plugin'

/**
 * The reader fields the plugins add, by resource and then by name, as the registry adds the framework's own: each on a
 * resource the app has, reading only fields of it. Read by whoever may read what they read.
 */
export const pluginReaders = (labeled: readonly LabeledContribution[], models: ReadonlyMap<string, ResourceModel>) => {
  const readers: Record<string, Record<string, BuiltInReader>> = {}
  const taken = new Map<string, string>()
  for (const { contribution, label } of labeled) {
    for (const [resource, fields] of Object.entries(contribution.readerFields ?? {})) {
      const model = pluggedResource(models, resource, label, 'reader fields')
      for (const [name, { field, reads, compute }] of Object.entries(fields)) {
        claim(taken, 'reader field', `${resource}.${name}`, label)
        const unknown = reads.find((read) => !Object.hasOwn(model.fields, read))
        if (unknown !== undefined) throw new Error(`${label} adds the reader field "${name}" to "${resource}", which reads "${unknown}", no field of it`)
        const definition = { reads: [...reads], compute }
        readers[resource] = { ...readers[resource], [name]: { model: readerFieldModel(name, field.readOnly().optional(), reads), definition } }
      }
    }
  }
  return readers
}

/** The framework's reader fields with the plugins', by resource; one name taken by both stops startup. */
export const withPluginReaders = (builtIn: Record<string, Record<string, BuiltInReader>>, plugged: Record<string, Record<string, BuiltInReader>>) => {
  const merged = { ...builtIn }
  for (const [resource, readers] of Object.entries(plugged)) {
    const taken = Object.keys(readers).find((name) => Object.hasOwn(builtIn[resource] ?? {}, name))
    if (taken !== undefined) throw new Error(`A server plugin adds the reader field "${taken}" to "${resource}", which the framework adds for its view's members title; rename it`)
    merged[resource] = { ...merged[resource], ...readers }
  }
  return merged
}
