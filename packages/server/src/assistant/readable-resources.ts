import type { Meta } from '../meta'
import type { Session } from '../types'
import type { ReadableResources } from './tools'

/**
 * The resources `session` may read or list, leaving out those it may only create in, with their views, labelled in the
 * best of the `preferred` languages the app's texts have.
 */
export const readableResources = async (meta: Pick<Meta, 'forCaller'>, session: Session, preferred: readonly string[] = []): Promise<ReadableResources> => {
  const { body } = await meta.forCaller(session, preferred)
  const models = body.resources.filter((model) => body.permissions[model.name]?.read)
  const names = new Set(models.map((model) => model.name))
  return { models, views: body.views.filter((view) => names.has(view.resource)) }
}
