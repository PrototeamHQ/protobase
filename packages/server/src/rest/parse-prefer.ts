/** What the `Prefer` header asks for, of what `/api/sb/rest/v1` does; anything else in it is left alone, as PostgREST does by default. */
export type Preferences = {
  return?: 'minimal' | 'representation' | 'headers-only'
  count?: 'exact' | 'planned' | 'estimated'
  resolution?: 'merge-duplicates' | 'ignore-duplicates'
  missing?: 'default' | 'null'
  /** `live`, which asks a read for a live token of its rows, as `/api/v1` gives one. */
  live?: true
}

const known: { [K in Exclude<keyof Preferences, 'live'>]-?: readonly NonNullable<Preferences[K]>[] } = {
  return: ['minimal', 'representation', 'headers-only'],
  count: ['exact', 'planned', 'estimated'],
  resolution: ['merge-duplicates', 'ignore-duplicates'],
  missing: ['default', 'null'],
}

/** Reads `Prefer: return=representation, count=exact`, in one header or several; the first of each kind counts. */
export const parsePrefer = (header: string | null): Preferences => {
  const preferences: Record<string, string | true> = {}
  for (const part of header?.split(',') ?? []) {
    const [name = '', value = ''] = part.trim().split('=').map((text) => text.trim())
    if (name === 'live' && value === '') preferences.live = true
    if (name in known && !(name in preferences) && (known[name as keyof typeof known] as readonly string[]).includes(value)) preferences[name] = value
  }
  return preferences as Preferences
}
