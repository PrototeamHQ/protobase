/**
 * The query parameters of the request's URL by name: a string for one given once, and the list of its values, in order,
 * for one given more than once.
 */
export const readQuery = (request: Request): Record<string, string | string[]> => {
  const params = new URL(request.url).searchParams
  return Object.fromEntries([...new Set(params.keys())].map((name) => {
    const values = params.getAll(name)
    return [name, values.length === 1 ? values[0]! : values]
  }))
}
