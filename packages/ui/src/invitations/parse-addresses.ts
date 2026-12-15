/**
 * The addresses in what someone typed or pasted, split at commas, semicolons, spaces and new lines, each once (in any
 * case) and in their order. They are not checked here: the server says which it refuses.
 */
export const parseAddresses = (typed: string) => {
  const seen = new Set<string>()
  return typed.split(/[\s,;]+/).filter((address) => {
    const key = address.toLowerCase()
    if (address === '' || seen.has(key)) return false
    seen.add(key)
    return true
  })
}
