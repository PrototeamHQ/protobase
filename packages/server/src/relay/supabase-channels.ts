/**
 * What the relay channels of supabase-js topics start with: `public` for a public topic's broadcasts and presence,
 * `private` for a private topic's broadcasts and `presence` for its presence, which Supabase authorizes apart, so each
 * takes its own receive-only flag. The relay opens all three (`open_channels`), and the changes service publishes the
 * database's broadcasts by the first two.
 */
export const supabaseChannelPrefixes = { public: 'sb:', private: 'sb-private:', presence: 'sb-presence:' } as const

/** The relay channel of a supabase-js topic's broadcasts, and of a public topic's presence too. */
export const supabaseChannel = (topic: string, isPrivate: boolean) => `${isPrivate ? supabaseChannelPrefixes.private : supabaseChannelPrefixes.public}${topic}`

/** The relay channel of a private supabase-js topic's presence. */
export const supabasePresenceChannel = (topic: string) => `${supabaseChannelPrefixes.presence}${topic}`

/** The longest topic whose channel name, with the longest prefix, still fits the relay's 256 bytes. */
export const maxTopicBytes = 256 - Math.max(...Object.values(supabaseChannelPrefixes).map((prefix) => prefix.length))
