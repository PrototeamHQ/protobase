import { resolveFieldPath } from '@protobase/layout'
import type { MessageCardsModel, ResourceModel } from '@protobase/schema'
import { matchErrors } from './view-related'
import { cardFieldErrors } from './view-related-cards'
import { readable } from './view-typed-field'

// A sensitive value never leaves the server, nor does what a sensitive relation leads to, so a card would show without it
const shownErrors = (path: string, resource: string, models: Record<string, ResourceModel>) => {
  const resolved = resolveFieldPath(models, resource, path)
  if (!resolved.ok) return [`fields: ${resolved.message}`]
  return resolved.steps.some(({ field }) => field.sensitive) ? [`fields: "${path}" is sensitive, so a card cannot show it`] : []
}

/** What is wrong with a conversation's cards on the messages of `messages`, against the full models; empty when nothing is. */
export const cardsErrors = (cards: MessageCardsModel, messages: string, models: Record<string, ResourceModel>): string[] => {
  const model = models[cards.resource]
  if (!model) return [`unknown resource "${cards.resource}"`]
  return [
    ...matchErrors(model, cards.field, messages).map((error) => `field: ${error}`),
    ...(cards.fields ?? []).flatMap((path) => shownErrors(path, cards.resource, models)),
    ...(cards.tone === undefined ? [] : cardFieldErrors('tone', cards.tone, model, ['enum'], 'an enum')),
  ]
}

/**
 * The cards as a caller whose `models` hold only what they may read sees them: gone when they cannot read the resource
 * or its relation, and without the fields and tone they cannot read. Its view keeps only the actions they may run.
 */
export const pruneCards = (cards: MessageCardsModel, models: Record<string, ResourceModel>): MessageCardsModel | undefined => {
  const { fields, tone, ...core } = cards
  const model = models[cards.resource]
  if (!readable(model, core.field)) return
  const shown = fields?.filter((path) => resolveFieldPath(models, cards.resource, path).ok)
  return { ...core, ...(shown && { fields: shown }), ...(readable(model, tone) && { tone }) }
}
