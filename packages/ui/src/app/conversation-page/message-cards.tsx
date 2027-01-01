import type { MessageCardsModel } from '@protobase/schema'
import { useAdminMeta } from '../meta-gate'
import type { LayoutRecord } from '../pages/record-scope'
import { RelatedCard } from '../related-cards/related-card'
import { tonedFields } from '../related-cards/toned-fields'

/**
 * A message's cards under its text, each a record drawn as a related section draws its cards: its title, its fields and
 * a button for each named action of its view that applies to it, run as the reader. Once an action changed the record,
 * the card shows what it changed.
 */
export const MessageCards = ({ option, cards }: { option: MessageCardsModel; cards: readonly LayoutRecord[] }) => {
  const { views } = useAdminMeta()
  const fields = tonedFields(option.fields ?? [], option.tone)
  return (
    <ul className="flex w-full max-w-xl flex-col gap-2 whitespace-normal">
      {cards.map((card) => <RelatedCard key={card.key} scope={card} view={views[card.model.name]} fields={fields} tone={option.tone} actions={option.actions ?? []} />)}
    </ul>
  )
}
