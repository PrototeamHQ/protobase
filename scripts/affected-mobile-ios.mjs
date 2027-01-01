// Says whether a change needs the mobile-ios job, the iOS plugin's Swift unit tests: as
// scripts/affected/suite-gate.mjs says for `mobileIos` in scripts/affected/rules.mjs.
import { gateSuite } from './affected/suite-gate.mjs'
import { mobileIos } from './affected/rules.mjs'

await gateSuite('the iOS Swift tests', mobileIos)
