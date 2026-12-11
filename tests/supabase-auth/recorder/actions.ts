import { decodeJwt } from 'jose'
import type { Sql } from 'postgres'
import type { ActionName, ActionsRecording, Run } from '../recording'
import type { Answer, AuthApi } from './auth-api'

// Each action the replica plays back, done through Supabase Auth's API twice, on two users with different values,
// with the statements it ran in the database.

/** The statements Supabase Auth runs while `act` does. */
export type StatementLog = { during: (act: () => Promise<void>) => Promise<Run['statements']> }

type Done = { answer: Answer; context: Run['context'] }

const recordRun = async (log: StatementLog, act: () => Promise<Done>): Promise<Run> => {
  const startedAt = new Date().toISOString()
  let done: Done | undefined
  const statements = await log.during(async () => void (done = await act()))
  return { startedAt, context: done!.context, status: done!.answer.status, statements }
}

const expectStatus = (name: string, answer: Answer, status: number) => {
  if (answer.status !== status) throw new Error(`${name} answered ${answer.status}, not ${status}: ${JSON.stringify(answer.body)}`)
  return answer
}

/** One run of every action, on users of their own named after `run`. */
const recordRuns = async (api: AuthApi, admin: Sql, log: StatementLog, run: 'a' | 'b') => {
  const metadataOf = async (id: string) => (await admin<{ meta: Record<string, unknown> }[]>`select raw_user_meta_data as meta from auth.users where id = ${id}`)[0]!.meta
  const email = `recorded-${run}@example.com`
  const password = `recorded-password-${run}`
  const runs: Partial<Record<ActionName, Run>> = {}

  runs.signUp = await recordRun(log, async () => {
    const data = { full_name: `Recorded ${run.toUpperCase()}` }
    const answer = expectStatus('Sign-up', await api.signUp(email, password, data), 200)
    return { answer, context: { email, password, data, userId: answer.body.user.id } }
  })
  const userId = runs.signUp.context.userId

  runs.passwordSignInRefused = await recordRun(log, async () => {
    const context = { email, userId, password: `wrong-password-${run}`, before: await metadataOf(userId) }
    return { answer: expectStatus('A sign-in with a wrong password', await api.passwordSignIn(email, context.password), 400), context }
  })

  let accessToken = ''
  runs.passwordSignIn = await recordRun(log, async () => {
    const before = await metadataOf(userId)
    const answer = expectStatus('Password sign-in', await api.passwordSignIn(email, password), 200)
    accessToken = answer.body.access_token
    return { answer, context: { email, userId, password, before, sessionId: decodeJwt(accessToken).session_id as string } }
  })

  runs.updateOwnUser = await recordRun(log, async () => {
    const data = run === 'a' ? { role: 'admin', app_role: 'admin' } : { role: 'editor', app_role: 'editor' }
    const context = { email, userId, sessionId: runs.passwordSignIn!.context.sessionId, data, before: await metadataOf(userId) }
    return { answer: expectStatus('Updating their own user', await api.updateOwnUser(accessToken, data), 200), context }
  })

  for (const duration of ['24h', 'none'] as const) {
    runs[`ban:${duration}`] = await recordRun(log, async () => {
      const context = { email, userId, before: await metadataOf(userId) }
      return { answer: expectStatus(`A ban of ${duration}`, await api.ban(userId, duration), 200), context }
    })
  }

  // A user the admin API creates, without a password, signing in by a one-time code.
  const codeEmail = `recorded-code-${run}@example.com`
  const created = expectStatus('Creating a user', await api.createUser(codeEmail, { full_name: `Recorded Code ${run.toUpperCase()}` }), 200)
  runs.codeSignIn = await recordRun(log, async () => {
    const context = { email: codeEmail, userId: created.body.id, before: await metadataOf(created.body.id) }
    return { answer: expectStatus('One-time-code sign-in', await api.codeSignIn(codeEmail), 200), context }
  })
  return runs as Record<ActionName, Run>
}

/** Both runs of every action; throws when the two ran different SQL, which a replay could not choose between. */
export const recordActions = async (api: AuthApi, admin: Sql, log: StatementLog): Promise<ActionsRecording> => {
  const a = await recordRuns(api, admin, log, 'a')
  const b = await recordRuns(api, admin, log, 'b')
  const names = Object.keys(a) as ActionName[]
  for (const name of names) {
    const sqlOf = (run: Run) => run.statements.map((statement) => statement.sql)
    if (JSON.stringify(sqlOf(a[name])) !== JSON.stringify(sqlOf(b[name]))) throw new Error(`The two runs of ${name} ran different statements`)
  }
  return Object.fromEntries(names.map((name) => [name, [a[name], b[name]]])) as ActionsRecording
}
