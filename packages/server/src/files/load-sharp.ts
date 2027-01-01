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

// The file sharp loads from, as the first module of `lookup` that finds it does; the ones after it are not looked at.
const findSharp = (lookup: string[]) => {
  for (const from of lookup) {
    try {
      return createRequire(from).resolve('sharp')
    } catch (error) {
      if ((error as { code?: unknown }).code !== 'MODULE_NOT_FOUND') throw error
    }
  }
  return
}

/** Where sharp is looked up, first found first: the app's folder `root`, the working directory, then the server's own. */
export const sharpLookup = (root?: string) => [...(root === undefined ? [] : [path.resolve(root, 'package.json')]), path.join(process.cwd(), 'package.json'), import.meta.url]

/**
 * sharp, when a resource has an image field that needs it: the first one a module of `lookup` finds. It is a native package an app without such fields does without, so
 * @protobase/server does not install it, and one with them does not start when it is missing.
 */
export const loadSharp = (models: ResourceModel[], lookup = sharpLookup()): Sharp | undefined => {
  const fields = imageFields(models)
  if (fields.length === 0) return
  const file = findSharp(lookup)
  if (!file) throw new AppError(`${fields.join(', ')} make image variants or placeholders, which need sharp, and it is not installed: run \`bun add sharp\` in the app, or install it where the server runs`)
  return createRequire(file)(file) as Sharp
}
