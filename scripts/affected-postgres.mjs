// Says whether a change needs the Postgres suite (`bun run test:postgres`). A release runs it whatever changed, as the
// last fail-safe (POSTGRES_FULL=true, from the release workflow). Otherwise it runs when the snapshot recordings differ
// from those at the base, or could not be compared (RECORDINGS, from scripts/affected-recordings.mjs, is not
// `unchanged`), and as scripts/affected/suite-gate.mjs says for `postgresSuite` in scripts/affected/rules.mjs,
// what the recordings cannot show.
import { gateSuite } from './affected/suite-gate.mjs'
import { postgresSuite } from './affected/rules.mjs'

const full = process.env.POSTGRES_FULL
if (full !== 'true' && full !== 'false') throw new Error(`POSTGRES_FULL must be true or false, not ${full ?? 'unset'}`)

await gateSuite('the Postgres suite', postgresSuite, {
  forced: process.env.RECORDINGS === 'unchanged' ? undefined : 'the snapshot recordings differ from those at the base, or were not compared',
  always: full === 'true' ? 'a release runs it whatever changed' : undefined,
})
