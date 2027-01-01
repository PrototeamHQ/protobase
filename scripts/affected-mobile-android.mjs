// Says whether a change needs the mobile-android job, the Android plugin's JVM unit tests: as
// scripts/affected/suite-gate.mjs says for `mobileAndroid` in scripts/affected/rules.mjs.
import { gateSuite } from './affected/suite-gate.mjs'
import { mobileAndroid } from './affected/rules.mjs'

await gateSuite('the Android JVM tests', mobileAndroid)
