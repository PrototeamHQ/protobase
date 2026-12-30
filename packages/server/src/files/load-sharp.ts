import { createRequire } from 'node:module'
import path from 'node:path'
import type { ResourceModel } from '@protobase/schema'
import { AppError } from '../app-error'
import type { Sharp } from './images'

// The image fields that need sharp, as `resource.field`: those with variants, an original or a placeholder.
const imageFields = (models: ResourceModel[]) =>
  models.flatMap((model) =>
    Object.values(model.fields).flatMap(({ name, file }) => (file && (file.variants || file.original || file.placeholder !== undefined) ? [`${model.name}.${name}`] : [])),
  )

// The file sharp loads from as a module at `from` finds it, or `undefined` when it is not installed there.
const sharpFrom = (from: string) => {
  try {
    return createRequire(from).resolve('sharp')
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'MODULE_NOT_FOUND') throw error
    return
  }
}

/**
 * sharp, when a resource has an image field that needs it: the one installed for the app, looked up from the working
 * directory, or else the one beside the server. It is a native package an app without such fields does without, so
 * @protobase/server does not install it, and one with them does not start when it is missing.
 */
export const loadSharp = (models: ResourceModel[], lookup = [path.join(process.cwd(), 'package.json'), import.meta.url]): Sharp | undefined => {
  const fields = imageFields(models)
  if (fields.length === 0) return
  const file = lookup.map(sharpFrom).find((found) => found !== undefined)
  if (!file) throw new AppError(`${fields.join(', ')} make image variants or placeholders, which need sharp, and it is not installed: run \`bun add sharp\` in the app, or install it where the server runs`)
  return createRequire(file)(file) as Sharp
}
