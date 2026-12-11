import type { Sql } from 'postgres'
import type { CodeSignInNull } from '../recording'
import type { AuthApi } from './auth-api'

// Which columns of auth.users Supabase Auth cannot do without for a one-time-code sign-in: for each column that may be
// NULL, a user the admin API creates gets NULL there and signs in by a code. A user another program writes, such as
// one a Protobase project creates, must have a value in each column whose NULL made the sign-in fail.

export const recordCodeSignInNulls = async (api: AuthApi, admin: Sql) => {
  const columns = await admin<{ name: string }[]>`select attname as name from pg_attribute
    where attrelid = 'auth.users'::regclass and attnum > 0 and not attisdropped and not attnotnull and attgenerated = '' order by attnum`
  const refused: CodeSignInNull[] = []
  for (const { name } of columns) {
    const email = `null-${name.replaceAll('_', '-')}@example.com`
    const created = await api.createUser(email, { full_name: name })
    if (created.status !== 200) throw new Error(`Creating ${email} answered ${created.status}`)
    await admin`update auth.users set ${admin(name)} = null where id = ${created.body.id}`
    const answer = await api.codeSignIn(email)
    if (answer.status !== 200) refused.push({ column: name, status: answer.status })
  }
  return refused
}
