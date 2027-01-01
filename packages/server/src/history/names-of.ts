import { anonymousUserId } from '../anonymous'
import type { Deps } from '../deps'

/** The names the app's sign-in knows of these users, in one read; a visitor has none. */
export const namesOf = async ({ history }: Deps, ids: readonly (string | null)[]): Promise<Record<string, string>> => {
  const asked = [...new Set(ids.flatMap((id) => (id === null || id === anonymousUserId ? [] : [id])))]
  return asked.length > 0 && history?.actorNames ? history.actorNames(asked) : {}
}
