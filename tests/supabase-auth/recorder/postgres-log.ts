import type { Statement } from '../recording'

// The statements a role ran, read from Postgres's log with log_min_duration_statement = 0 and Supabase's image's
// log_line_prefix ('%h %m [%p] %q%u@%d '): each `execute` of a prepared statement with the parameters its DETAIL line
// lists, and each simple query. psql's deallocations of prepared statements are left out.

const entryPattern = /^\S+ \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+ \w+ \[(\d+)\] (\S*)@\S* (LOG|DETAIL):  ([\s\S]*)$/
const statementPattern = /^duration: [\d.]+ ms {2}(execute [^:]+|statement): ([\s\S]*)$/
const parameterPattern = /\$(\d+) = (?:NULL|'((?:[^']|'')*)')(?:, |$)/y

type Entry = { pid: string; user: string; kind: string; text: string }

/** The log's entries, a continuation line (one that starts with a tab) joined to the entry it continues. */
const entries = (lines: string[]) => {
  const found: Entry[] = []
  for (const line of lines) {
    if (line.startsWith('\t') && found.length > 0) {
      found.at(-1)!.text += `\n${line.slice(1)}`
      continue
    }
    const match = entryPattern.exec(line)
    if (match) found.push({ pid: match[1]!, user: match[2]!, kind: match[3]!, text: match[4]! })
  }
  return found
}

/** `$1 = 'a', $2 = NULL` as its values, in order. */
export const parseParameters = (text: string) => {
  const values: (string | null)[] = []
  parameterPattern.lastIndex = 0
  while (parameterPattern.lastIndex < text.length) {
    const start = parameterPattern.lastIndex
    const match = parameterPattern.exec(text)
    if (!match || Number(match[1]) !== values.length + 1) throw new Error(`Unreadable parameters at ${start}: ${text.slice(start, start + 80)}`)
    values.push(match[2] === undefined ? null : match[2].replaceAll("''", "'"))
  }
  return values
}

/** The statements `user` ran in `lines` of the log, in the order the server ran them. */
export const statementsOf = (lines: string[], user: string) => {
  const statements: Statement[] = []
  // The statement each backend executed last, which the DETAIL line right after it gives the parameters of.
  const executing = new Map<string, Statement>()
  for (const entry of entries(lines)) {
    if (entry.user !== user) continue
    if (entry.kind === 'DETAIL') {
      const statement = executing.get(entry.pid)
      if (statement && entry.text.startsWith('Parameters: ')) statement.params = parseParameters(entry.text.slice('Parameters: '.length))
      executing.delete(entry.pid)
      continue
    }
    executing.delete(entry.pid)
    const match = statementPattern.exec(entry.text)
    if (!match) continue
    const statement: Statement = { sql: match[2]!, params: [] }
    if (/^deallocate /i.test(statement.sql)) continue
    statements.push(statement)
    if (match[1]!.startsWith('execute')) executing.set(entry.pid, statement)
  }
  return statements
}
