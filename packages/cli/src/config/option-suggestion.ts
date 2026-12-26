import { closest, distance } from 'fastest-levenshtein'

/** Give spelling help when a declared option is close to the key the app wrote. */
export const suggestOption = (key: string, names: readonly string[]) => {
  if (!names.length) return
  const name = closest(key, names)
  if (distance(key, name) <= 2) return name
}
