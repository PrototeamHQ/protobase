import { peopleChannel } from './people-channel'

/** Where a channel resource's membership comes from: a resource whose records each put one person in one channel. */
export type RelayMembers = {
  /** The resource, such as `conversation_members`. */
  resource: string
  /** Its relation field to the channel resource, such as `conversation_id`. */
  channel: string
  /** Its field holding the person's user id, such as `user_id`. */
  user: string
}

/**
 * Where a channel resource's membership comes from: a JSON field of user ids on the channel record itself, as a
 * conversation page's `members`. Who is in each channel is kept in `realtime.members`, which `protobase migration`
 * writes with the triggers that keep it, so tickets and notices read it by index.
 */
export type RelayListedMembers = {
  /** The channel resource's JSON field listing its members' user ids, such as `members`. */
  field: string
  /**
   * `'when-null'`: a record whose field is null reaches every member of its tenant's organization, such as a public
   * channel beside private ones that list their members; an empty list still reaches nobody. With organizations off,
   * a null field reaches the app's people, or the kept organization's people when it is pinned.
   */
  organization?: 'when-null'
}

/** A resource whose records are channels on the relay, `<resource>/<key>`. */
export type RelayChannelOptions = {
  /**
   * Who is in each channel. Without it the channel is open: whoever may read the record gets it in a ticket when they
   * ask for it, a visitor of the anonymous role too.
   */
  members?: RelayMembers | RelayListedMembers
  /** A field of the records noticed on the channel that lists the user ids a record mentions, such as a message's `mentions`. */
  mentions?: string
  /**
   * The events its members may send each other on a channel through the relay, by name, such as `{ ring: ... }`; the
   * relay refuses any other. A conversation page with `typing` declares `typing` itself.
   */
  events?: Record<string, RelayClientEvent>
}

/** An event clients may send on a channel: its payload's JSON schema and size, and how often one person may send it. */
export type RelayClientEvent = {
  /** The payload's JSON schema, draft 2020-12 unless it names another; it may load no other document. */
  schema: Record<string, unknown>
  /**
   * The payload's largest size in bytes, 1 to 65536.
   * @configInteger 1 65536
   */
  maxBytes: number
  /**
   * How often one person may send it, a second, over all their sockets.
   * @configExclusiveMinimum 0
   */
  perSecond: number
  /**
   * How many one person may send at once before `perSecond` holds them back.
   * @configInteger 1
   */
  burst: number
}

/**
 * Where the relay's presence reports go: a resource of the app's own with one record per person, which the reports
 * keep current, so its changes raise the app's events as any other record's do.
 */
export type RelayPresence = {
  /** The resource, such as `presences`: captured, such as with `.live()`, and keyed by its user field. */
  resource: string
  /** Its field holding the person's user id, its key, such as `user_id`. */
  user: string
  /** Its field holding `online`, `away` or `offline`, such as `status`. */
  status: string
  /** Its timestamp field holding when the status began, such as `since`. */
  at: string
  /** The bearer token the relay's presence reports carry, at least 32 characters; defaults to `realtimeVariables.presenceKey`. */
  key?: string
}

/**
 * The realtime relay the app hands its connections to (`realtime.relay` in `protobase.config.ts`). Its address, id
 * and keys default to the variables of `realtimeVariables`, which a platform that runs the relay sets.
 */
export type RealtimeRelayOptions = {
  /**
   * The relay's address as the app's server reaches it, such as `http://relay:4000` on a private network: its app
   * commands go there. Pages connect at `socketUrl` instead.
   */
  url?: string
  /**
   * The relay's socket as pages reach it, which a connect ticket names: a path on the app's own address, `/api/realtime/socket`
   * by default, where a reverse proxy in front of the app passes `/api/realtime/socket/` to the relay's `/socket/`, or
   * a URL such as `wss://relay.example.com/socket`, without a query or fragment.
   */
  socketUrl?: string
  /** The app's id on the relay. */
  app?: string
  /** One of the app's API keys on the relay, which its commands carry. */
  apiKey?: string
  /** One of the app's ticket keys on the relay, which signs the connect tickets. */
  ticketKey?: string
  /**
   * The channel resources by name. Defaults to one for each resource whose conversation page has `members`, with that
   * field as its members (`defaultRelayChannels`).
   */
  channels?: Record<string, RelayChannelOptions>
  /** Turns on presence: the relay reports who is online, away or offline, and the app keeps it in this resource. */
  presence?: RelayPresence
  /**
   * The relay's request limit for the app, its `limits.request_bytes`: a join or leave goes in requests within it, and
   * a notice over it, or a join or leave of someone whose request alone is, which the relay would refuse, is dropped and
   * reported where it is queued. 65536 by default, at most 524288.
   * @configInteger 1 524288
   */
  requestBytes?: number
  /**
   * `false`: no change of a record is noticed on the channels, which then carry their members' events and who is in
   * them alone, and pages follow the records over live queries, as they do the resources of no channel. On by default.
   */
  notices?: boolean
}

/** `realtime.relay` with its address, id and keys, the presence key included, from the config or the environment. */
export type RealtimeRelaySettings = Omit<RealtimeRelayOptions, 'presence'> &
  Required<Pick<RealtimeRelayOptions, 'url' | 'socketUrl' | 'app' | 'apiKey' | 'ticketKey' | 'channels'>> & { presence?: RelayPresence & { key: string } }

/** Where pages connect to the relay unless `realtime.relay.socketUrl` says otherwise: a path on the app's own address. */
export const defaultRelaySocketUrl = '/api/realtime/socket'

/**
 * The variables a platform that runs the relay sets, which `realtime.relay`'s addresses, id and keys default to, each
 * named after its setting.
 */
export const realtimeVariables = {
  url: 'PROTOBASE_REALTIME_RELAY_URL',
  socketUrl: 'PROTOBASE_REALTIME_RELAY_SOCKET_URL',
  app: 'PROTOBASE_REALTIME_RELAY_APP',
  apiKey: 'PROTOBASE_REALTIME_RELAY_API_KEY',
  ticketKey: 'PROTOBASE_REALTIME_RELAY_TICKET_KEY',
  presenceKey: 'PROTOBASE_REALTIME_RELAY_PRESENCE_KEY',
} as const

const appPattern = /^[a-z0-9_-]{1,64}$/
const minKeyLength = 32

const maxEventBytes = 65536

/** The relay's request limit for an app unless `realtime.relay.requestBytes` says otherwise, as the relay's own example sets it. */
export const defaultRequestBytes = 64 * 1024

/** The highest `realtime.relay.requestBytes`, half the largest job payload, so one command always fits in a job. */
export const maxRequestBytes = 512 * 1024
// Names the relay keeps for its own frames.
const reservedEvents = new Set(['heartbeat', 'interest', 'presence', 'client_event'])

/**
 * An event's limit as a number: one read from the environment (`{ "$env": ... }` in a JSON config) is text, such as
 * `"128"`, and counts as the number it writes; any other value stays as it is, for the check to refuse.
 */
export const eventLimit = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : value)

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.length > 0

const checkEvents = (where: string, events: unknown) => {
  if (typeof events !== 'object' || events === null || Array.isArray(events)) throw new Error(`${where} must be an object of events by name`)
  for (const [name, event] of Object.entries(events as Record<string, RelayClientEvent>)) {
    if (name.length === 0 || new TextEncoder().encode(name).length > 64 || reservedEvents.has(name) || name.startsWith('phx_')) throw new Error(`${where}: "${name}" must be 1 to 64 bytes and none of heartbeat, interest, presence, client_event and phx_*`)
    const schema = event?.schema
    if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) throw new Error(`${where}.${name}.schema must be a JSON schema object`)
    const [maxBytes, perSecond, burst] = [event.maxBytes, event.perSecond, event.burst].map(eventLimit)
    if (!Number.isInteger(maxBytes) || (maxBytes as number) < 1 || (maxBytes as number) > maxEventBytes) throw new Error(`${where}.${name}.maxBytes must be a whole number from 1 to ${maxEventBytes}`)
    if (typeof perSecond !== 'number' || !(perSecond > 0) || !Number.isFinite(perSecond)) throw new Error(`${where}.${name}.perSecond must be a positive number`)
    if (!Number.isInteger(burst) || (burst as number) < 1) throw new Error(`${where}.${name}.burst must be a positive whole number`)
  }
}

// No members, members records of a resource, or a field of the channel record.
const membersShape = (members: RelayChannelOptions['members']) => {
  if (members === undefined) return true
  if (typeof members !== 'object' || members === null) return false
  if ('field' in members) {
    const { field, organization, ...rest } = members
    return nonEmpty(field) && (organization === undefined || organization === 'when-null') && Object.keys(rest).length === 0
  }
  return nonEmpty(members.resource) && nonEmpty(members.channel) && nonEmpty(members.user)
}

/** The options, or an error naming what is wrong with their shape; `relayModels` checks them against the resources. */
export const checkRelayOptions = (options: RealtimeRelayOptions): RealtimeRelaySettings => {
  if (!nonEmpty(options?.url) || !/^https?:\/\//.test(options.url)) throw new Error(`realtime.relay.url or ${realtimeVariables.url} must start with https:// or http://, not ${JSON.stringify(options?.url)}`)
  const socketUrl = options.socketUrl ?? defaultRelaySocketUrl
  // No query or fragment: the client appends `/websocket` or `/sse` and the ticket to it.
  if (!/^(\/$|\/[^/?#]|(https?|wss?):\/\/)[^?#]*$/.test(socketUrl)) throw new Error(`realtime.relay.socketUrl or ${realtimeVariables.socketUrl} must be a path such as /api/realtime/socket or start with wss://, ws://, https:// or http://, without a query or fragment, not ${JSON.stringify(socketUrl)}`)
  if (typeof options.app !== 'string' || !appPattern.test(options.app)) throw new Error(`realtime.relay.app or ${realtimeVariables.app} must be 1 to 64 of a-z, 0-9, _ and -, as the relay names the app, not ${JSON.stringify(options.app)}`)
  for (const key of ['apiKey', 'ticketKey'] as const) {
    const value = options[key]
    if (typeof value !== 'string' || value.length < minKeyLength) throw new Error(`realtime.relay.${key} or ${realtimeVariables[key]} must be a string of at least ${minKeyLength} characters`)
  }
  if (typeof options.channels !== 'object' || options.channels === null || Array.isArray(options.channels)) throw new Error('realtime.relay.channels must be an object of channel resources by name')
  for (const [name, channel] of Object.entries(options.channels)) {
    if (name === peopleChannel) throw new Error(`realtime.relay.channels.${peopleChannel}: ${peopleChannel}/<organization> is the channel of an organization's presence, so no channel resource takes the name ${peopleChannel}`)
    if (!membersShape(channel?.members)) throw new Error(`realtime.relay.channels.${name}.members must be { resource, channel, user } or { field, organization?: 'when-null' }`)
    if (channel?.mentions !== undefined && !nonEmpty(channel.mentions)) throw new Error(`realtime.relay.channels.${name}.mentions must name a field`)
    if (channel?.events !== undefined) checkEvents(`realtime.relay.channels.${name}.events`, channel.events)
  }
  // Text from the environment counts as the number it writes, as an event's limits do.
  const requestBytes = eventLimit(options.requestBytes)
  if (requestBytes !== undefined && (!Number.isInteger(requestBytes) || (requestBytes as number) < 1 || (requestBytes as number) > maxRequestBytes)) throw new Error(`realtime.relay.requestBytes must be a whole number from 1 to ${maxRequestBytes}, not ${JSON.stringify(requestBytes)}`)
  const presence = options.presence
  if (presence !== undefined) {
    if (!(nonEmpty(presence?.resource) && nonEmpty(presence.user) && nonEmpty(presence.status) && nonEmpty(presence.at))) throw new Error('realtime.relay.presence must be { resource, user, status, at, key }')
    if (typeof presence.key !== 'string' || presence.key.length < minKeyLength) throw new Error(`realtime.relay.presence.key or ${realtimeVariables.presenceKey} must be a string of at least ${minKeyLength} characters`)
    if (/\s/.test(presence.key)) throw new Error(`realtime.relay.presence.key or ${realtimeVariables.presenceKey} must hold no spaces, as it is sent as a bearer token`)
  }
  return { ...options, socketUrl, ...(requestBytes !== undefined && { requestBytes }) } as RealtimeRelaySettings
}

/**
 * `realtime.relay` with each of its addresses, id and keys, the presence key included, the config leaves out taken from
 * its variable in `env`, then checked: a value in the config wins, and one missing from both fails the check, naming
 * the key and its variable.
 */
export const relaySettings = (options: RealtimeRelayOptions, env: Record<string, string | undefined>) =>
  checkRelayOptions({
    ...options,
    url: options.url || env[realtimeVariables.url],
    socketUrl: options.socketUrl || env[realtimeVariables.socketUrl] || undefined,
    app: options.app || env[realtimeVariables.app],
    apiKey: options.apiKey || env[realtimeVariables.apiKey],
    ticketKey: options.ticketKey || env[realtimeVariables.ticketKey],
    ...(options.presence && { presence: { ...options.presence, key: options.presence.key || env[realtimeVariables.presenceKey] } }),
  })
