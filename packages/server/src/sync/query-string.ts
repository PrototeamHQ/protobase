// Lists and objects in brackets, as PHP and qs read them: `where[0][type]=after`.
const pairs = (name: string, value: unknown): [string, string][] => {
  if (value === undefined || value === null) return []
  if (value instanceof Date) return [[name, value.toISOString()]]
  if (typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => pairs(`${name}[${key}]`, item))
  return [[name, String(value)]]
}

/** `url` with `query` added to what it has. */
export const withQuery = (url: string, query: Record<string, unknown>) => {
  const built = new URL(url)
  for (const [name, value] of Object.entries(query)) for (const [key, text] of pairs(name, value)) built.searchParams.append(key, text)
  return built.href
}
