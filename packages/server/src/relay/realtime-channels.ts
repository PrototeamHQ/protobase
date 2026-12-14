import type { ResourceModel, ViewModel } from '@protobase/schema'
import { capturedBy } from '../changes/capture-sql'
import type { RealtimeRelayOptions, RelayChannelOptions } from './relay-options'
import { listedFieldProblem } from './relay-models'

/** What the relay's channels are derived from: the app's views and resources, and whether it has its own sign-in. */
export type RelayApp = { views: readonly ViewModel[]; models: readonly ResourceModel[]; signIn: boolean }

/**
 * The relay's channels an app gets without declaring them: one for each resource whose conversation page has
 * `members`, a JSON field of user ids on the record, with that field as its members, when its changes are captured,
 * such as with `.live()`, so the relay hears who joins and leaves, its key is one field and the field's changes are
 * captured (`listedFieldProblem`). A page without `members` gives none, as a channel without members would be open.
 * Views of one resource that list members in different fields stop it: the channel takes one.
 */
export const defaultRelayChannels = ({ views, models }: Pick<RelayApp, 'views' | 'models'>): Record<string, RelayChannelOptions> => {
  const captured = capturedBy(models)
  const byName = new Map(models.map((model) => [model.name, model]))
  const fields = new Map<string, string>()
  for (const view of views) {
    const page = view.record
    if (!page || !('conversation' in page) || page.conversation.members === undefined) continue
    const model = byName.get(view.resource)
    if (!model || !captured(model) || model.primaryKey.length !== 1 || listedFieldProblem(model, page.conversation.members)) continue
    const other = fields.get(view.resource)
    if (other !== undefined && other !== page.conversation.members) throw new Error(`Views of "${view.resource}": their conversation pages list members in "${other}" and "${page.conversation.members}", but the relay's channel on "${view.resource}" takes one members field`)
    fields.set(view.resource, page.conversation.members)
  }
  return Object.fromEntries([...fields].map(([resource, field]) => [resource, { members: { field } }]))
}

// An app without sign-in has visitors only, who are no one's members: its channels are the open ones it declares, and
// it can be moved to the relay with a live resource, whose pages follow their list and record queries over it.
const visitorChannels = (declared: RealtimeRelayOptions | undefined, models: readonly ResourceModel[]) => {
  const channels = declared?.channels ?? {}
  const listing = Object.keys(channels).find((name) => channels[name]?.members !== undefined)
  if (listing !== undefined) throw new Error(`realtime.relay.channels.${listing} has members, but the app has no sign-in of its own for anyone to be one: without sign-in, a channel is open`)
  if (declared || models.some((model) => model.live)) return channels
  return
}

/**
 * The channels of the relay the app uses or can be moved to. With sign-in: `realtime.relay`'s, else the defaults, none
 * when it has live resources only, and undefined with neither a live resource, whose pages follow it, nor a default
 * channel. Without sign-in, for its visitors: `realtime.relay`'s open channels, none when it declares none, and
 * undefined when it has neither `realtime.relay` nor a live resource; a channel with members stops it. It decides
 * whether `protobase migration` writes the relay's part, the build's manifest entry, and what the platform's switch
 * turns on.
 */
export const appRelayChannels = (declared: RealtimeRelayOptions | undefined, app: RelayApp) => {
  if (!app.signIn) return visitorChannels(declared, app.models)
  if (declared) return declared.channels ?? defaultRelayChannels(app)
  const derived = defaultRelayChannels(app)
  return Object.keys(derived).length > 0 || app.models.some((model) => model.live) ? derived : undefined
}
