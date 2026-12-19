import type { ReaderValues, SessionFactValue } from '@protobase/schema'
import type { Session } from '../types'

// Session facts: what the app works out from the session alone, such as whether the person is a guest, which conditions
// read as `@session.<name>`. They read the session and nothing else, no database and no outside service, so `/meta`
// stays a trim of what the server fixed as it started for each caller (see `createMeta`).

/** Works out one fact from the session as the request's authenticator gave it; `undefined` when it has none for it. */
export type SessionFact = (session: Session) => SessionFactValue | undefined

const factName = /^[a-z][a-z0-9_]*$/

/** Throws for a fact name a condition could not name, as `@session.<name>` takes lowercase words joined by `_`. */
export const checkFactNames = (facts: Readonly<Record<string, SessionFact>>, label: string) => {
  const wrong = Object.keys(facts).filter((name) => !factName.test(name))
  if (wrong.length > 0) throw new Error(`${label} names the session facts ${wrong.map((name) => `"${name}"`).join(', ')}: a fact's name is lowercase words joined by _, such as guest or plan_name`)
}

/** The facts of `session`, by name, those without a value left out. */
export const sessionFactsOf = (session: Session, facts: Readonly<Record<string, SessionFact>>): NonNullable<ReaderValues['facts']> =>
  Object.fromEntries(Object.entries(facts).flatMap(([name, fact]) => {
    const value = fact(session)
    return value === undefined ? [] : [[name, value]]
  }))

/** The app's own facts, their names checked. */
export const checkedFacts = (facts: Readonly<Record<string, SessionFact>>) => {
  checkFactNames(facts, 'The app')
  return facts
}
