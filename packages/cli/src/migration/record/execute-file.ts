import postgres, { type ISql } from 'postgres'
import { afterFileOf } from './after-file'

// Each file runs as the text of a PL/pgSQL EXECUTE, passed as a setting so it needs no quoting: Postgres refuses
// BEGIN, COMMIT, ROLLBACK, SAVEPOINT and a committing DO or procedure there, and statements that cannot run in a
// transaction, so no file ends the transaction early.
export const executeFile = "do $migration$ begin execute current_setting('migrations.file'); end $migration$"

// Postgres's errors for a statement that cannot run inside the file's transaction: one that begins, ends or splits it
// (0A000, from `executeFile`'s EXECUTE), one that ends it from a DO block or procedure (2D000), and one that cannot run
// in a transaction (25001), such as `create index concurrently`.
const outsideTransaction = (error: unknown) =>
  error instanceof postgres.PostgresError && ((error.code === '0A000' && error.routine === 'exec_stmt_dynexecute') || error.code === '2D000' || error.code === '25001')

/** Runs `file`'s `text` in `tx`'s transaction, saying which file needs an `.after.sql` when a statement cannot run there. */
export const executeMigration = async (tx: ISql, { file, text }: { file: string; text: string }) => {
  await tx.unsafe("select set_config('migrations.file', $1, true)", [text])
  await tx.unsafe(executeFile).catch((error: unknown) => {
    if (!outsideTransaction(error)) throw error
    throw new Error(`${file} has a statement that cannot run inside \`migrate\`'s transaction, which every file runs in, such as BEGIN, COMMIT or \`create index concurrently\`: remove what begins, ends or splits the transaction, and put what must run outside one in ${afterFileOf(file)}, which runs once the transaction commits`, { cause: error })
  })
}
