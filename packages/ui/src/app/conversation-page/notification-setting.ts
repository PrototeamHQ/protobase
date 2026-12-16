import { isApiError } from '@protobase/client'
import type { FieldModel } from '@protobase/schema'

/** The values a reader's setting is written with, such as `{ muted: true }`. */
export type SettingValues = Record<string, unknown>

/** How the reader's own setting is found and written; `create` rejects with a 409 when they already have one. */
export type SettingStore = {
  find: () => Promise<string | undefined>
  create: (values: SettingValues) => Promise<unknown>
  update: (key: string, values: SettingValues) => Promise<unknown>
}

/**
 * Writes `values` to the reader's setting, by the key of the one they have, `found`, or by creating it. A create
 * another tab beat to it, refused as taken, changes the one that tab made instead: the latest choice is the one kept.
 */
export const saveSetting = async (store: SettingStore, found: string | undefined, values: SettingValues) => {
  if (found !== undefined) return store.update(found, values)
  return store.create(values).catch(async (failed: unknown) => {
    if (!isApiError(failed) || failed.status !== 409) throw failed
    const made = await store.find()
    if (made === undefined) throw failed
    return store.update(made, values)
  })
}

/** The value a field shows before the reader has a setting: the value a create gives it, none when the database decides. */
export const valueBeforeSetting = (field: FieldModel | undefined) => (field?.default && 'value' in field.default ? field.default.value : undefined)
