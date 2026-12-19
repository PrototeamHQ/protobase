// Setup for the unit tests: they run on Bun, as CI runs them, so dates and numbers are written with the ICU data Bun
// ships (ICU 78.3, CLDR 48 with Bun 1.4.4). Node ships its own, which writes some of them differently, such as en-GB's
// "24–30 Aug 2026" for "24 – 30 Aug 2026" on Node 22, so running them on Node fails here instead of in those tests.
if (!process.versions.bun) {
  throw new Error(`The unit tests run on Bun, whose ICU data they expect, not on Node ${process.version}: run them with bun run test`)
}
