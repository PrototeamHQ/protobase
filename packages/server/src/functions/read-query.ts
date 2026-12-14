/**
 * The query parameters of the request's URL by name: a string for one given once, and the list of its values, in order,
 * for one given more than once.
 */
export const readQuery = (request: Request): Record<string, string | string[]> => {
  const valuesOf = new Map<string, string[]>()
  for (const [name, value] of new URL(request.url).searchParams) {
    const values = valuesOf.get(name)
    if (values) values.push(value)
    else valuesOf.set(name, [value])
  }
  return Object.fromEntries([...valuesOf].map(([name, values]) => [name, values.length === 1 ? values[0]! : values]))
}
