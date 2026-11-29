import type { Locale } from '@protobase/schema/internal'
import type { Session } from '../types'
import type { ModelSettings, ReasoningEffort } from './chat-completions'
import type { Conversation } from './conversations'
import type { ToolRecords } from './records'
import type { AssistantTool, ReadableResources } from './tools'

export type TurnOptions = {
  model: ModelSettings
  conversation: Conversation
  session: Session
  /** The system prompt. */
  system: string
  tools?: AssistantTool[]
  /** What tools get as `records`; without it, their calls fail. */
  records?: ToolRecords
  /** What tools get as `resources`; without it, no resources. */
  resources?: () => Promise<ReadableResources>
  /** Model calls in one turn before it stops. Default 8. */
  maxSteps?: number
  /** Gets errors other than the model endpoint's refusals and a read-only database's, which the user only sees as a failure. */
  report?: (error: unknown) => void
  /** Text the model reads before the user's message, such as the page they are on; the transcript keeps it with the message. */
  context?: string
  /** How much a reasoning model thinks before it answers (OpenRouter's `reasoning.effort`); the model's default without it. */
  reasoning?: ReasoningEffort
  /**
   * Marks prompt-cache breakpoints (`cache_control`) on the system prompt, the transcript before this turn and the
   * latest message, so an endpoint that caches on them (OpenRouter, Anthropic) bills the repeated prefix as a cache read.
   * Off by default: an endpoint that does not know the field may refuse it.
   */
  cache?: boolean
  /** The language of the texts the user sees, such as cards; English by default, as the dock sends none. */
  locale?: Locale
  /** The clock a card's expiry is set by. */
  now?: () => Date
}
