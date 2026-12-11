// A transaction snapshot Postgres gave (pg_current_snapshot()::text, `xmin:xmax:xip`) holds its transaction ids, which
// differ on every recording. A recording keeps each as a token, numbered in the order it first came back, and the test
// sees `0:<n>:`, which no real snapshot is, as a real one's xmin is a normal transaction id. Only a whole value counts.

const snapshot = /^\d+:\d+:(?:\d+(?:,\d+)*)?$/
const token = /\{\{snapshot:(\d+)\}\}/g
const fake = /^0:(\d+):$/

const fakeSnapshot = (n: number) => `0:${n}:`

/** Replaces each token in `text` with the snapshot the test sees for it. */
export const decodeSnapshots = (text: string) => text.replace(token, (_, n: string) => fakeSnapshot(Number(n)))

/** The snapshots Postgres gave in one recording, real on the way in and tokens in the file. */
export const createServerSnapshots = () => {
  const numbers = new Map<string, number>()
  const reals = new Map<string, string>()

  const encodeResult = (texts: string[]) => {
    for (const text of texts) {
      if (!snapshot.test(text) || fake.test(text) || numbers.has(text)) continue
      const n = numbers.size + 1
      numbers.set(text, n)
      reals.set(fakeSnapshot(n), text)
    }
    return (text: string) => (numbers.has(text) ? `{{snapshot:${numbers.get(text)}}}` : text)
  }
  const toReal = (text: string) => reals.get(text) ?? text
  const toKept = (text: string) => {
    const real = reals.get(text)
    return real === undefined ? text : `{{snapshot:${numbers.get(real)}}}`
  }

  return { encodeResult, toReal, toKept }
}
