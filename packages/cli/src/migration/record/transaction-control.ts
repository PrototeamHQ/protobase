import { afterFileOf } from './after-file'

// A migration runs inside `migrate`'s transaction, which a file cannot begin, end or split: Postgres refuses these
// there, and `migrate` refuses them first, naming the file and the way out.
const control = /^(begin|start|commit|end|rollback|abort|savepoint|release|prepare)\b/i

// What opens a span whose text is not a statement's start: a string, a quoted name, a comment or a dollar-quoted body.
const opener = /'|"|--|\/\*|\$(?:[A-Za-z_]\w*)?\$/g

/** The first word of each statement of `text`, skipping strings, quoted names, comments and dollar-quoted bodies. */
const statementStarts = (text: string) => {
  const starts: string[] = []
  let at = 0
  let start = true
  while (at < text.length) {
    // At a statement's start, past its blanks: its first word, unless a comment comes first, which is skipped below.
    if (start) {
      at += /^\s*/.exec(text.slice(at))![0].length
      const commented = text.startsWith('--', at) || text.startsWith('/*', at)
      const word = /^[A-Za-z_]+/.exec(text.slice(at))
      if (word) starts.push(word[0])
      start = commented
    }
    opener.lastIndex = at
    const span = opener.exec(text)
    const semicolon = text.indexOf(';', at)
    if (semicolon !== -1 && (!span || semicolon < span.index)) {
      at = semicolon + 1
      start = true
      continue
    }
    if (!span) break
    const close = span[0] === '--' ? '\n' : span[0] === '/*' ? '*/' : span[0]
    const end = text.indexOf(close, span.index + span[0].length)
    at = end === -1 ? text.length : end + close.length
  }
  return starts
}

/** Why `migrate` refuses `file` before applying anything: a statement that would begin, end or split its transaction. */
export const transactionControl = (file: string, text: string) => {
  const found = statementStarts(text).find((word) => control.test(word))
  if (!found) return
  return `${file} has ${found.toUpperCase()}, but \`migrate\` runs every file inside its own transaction, which a file cannot begin, end or split: remove it, and put what must run outside a transaction, such as \`create index concurrently\`, in ${afterFileOf(file)}, which runs once the transaction commits`
}
