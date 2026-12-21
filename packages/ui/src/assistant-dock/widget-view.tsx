import type { AssistantWidgetPart } from '@protobase/schema'
import { ActionCard } from '../action-card'
import { text } from './messages'

/** The part's fallback as a plain card with `note`, or a muted line naming the part when it has none. */
const Fallback = ({ part, note }: { part: AssistantWidgetPart; note: string }) =>
  part.fallback ? (
    <ActionCard title={part.fallback.title} note={note}>
      {part.fallback.body && <p>{part.fallback.body}</p>}
    </ActionCard>
  ) : (
    <p className="text-xs text-muted-foreground">{`${part.name}: ${note}`}</p>
  )

/** A widget part, as its fallback card: an app has no code of its own in the browser to draw it live with. */
export const WidgetView = ({ part }: { part: AssistantWidgetPart }) => <Fallback part={part} note={text('cannotShowLive')} />
