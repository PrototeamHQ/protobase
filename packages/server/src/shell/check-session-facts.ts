// A condition's `@session.<name>` names a fact the app or a plugin declares, so a misspelt one stops startup rather than
// never holding. Conditions are the `when` of blocks, layout items and actions wherever the config holds them.

const sessionName = /@session\.([a-z][a-z0-9_]*)/g

// Every `when` text in a part of the config, at any depth
const conditions = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(conditions)
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, entry]) => (key === 'when' && typeof entry === 'string' ? [entry] : conditions(entry)))
}

/** Throws naming each part whose conditions read a session fact that `declared` does not have. */
export const checkSessionFacts = (parts: ReadonlyArray<{ at: string; config: unknown }>, declared: ReadonlySet<string>) => {
  const problems = parts.flatMap(({ at, config }) => {
    const unknown = [...new Set(conditions(config).flatMap((when) => [...when.matchAll(sessionName)].map((match) => match[1]!)))].filter((name) => !declared.has(name))
    return unknown.map((name) => `${at}: @session.${name} is no session fact the app or its plugins declare${declared.size > 0 ? ` (they declare ${[...declared].join(', ')})` : ''}`)
  })
  if (problems.length > 0) throw new Error(`The conditions read session facts nobody declares:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
