import { Command, Option } from 'commander'
import { createInterface } from 'node:readline/promises'
import { pinOptions } from '../organizations/register'
import { parseTtl } from './ttl'

// The modules that load the project's auth, and @protobase/server with it, are imported when a command runs.
const out = (text: string) => process.stdout.write(text)

const loadAuth = async () => (await import('./load-auth')).loadProjectAuth(process.cwd())

// The app's database, where the consent records are
const projectDb = async () => {
  if (!process.env.DATABASE_URL) throw new Error('No database: set DATABASE_URL')
  const [{ default: pg }, { openAppDatabase }] = await Promise.all([import('pg'), import('../project/pg-db')])
  return openAppDatabase(pg, process.env.DATABASE_URL).db
}

const projectApi = async () => {
  const [{ usersApi }, auth] = await Promise.all([import('./users-api'), loadAuth()])
  return usersApi(auth)
}

const ask = async (question: string) => {
  if (!process.stdin.isTTY) throw new Error('Confirmation needs a terminal; pass --yes to skip it')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question(question)
  rl.close()
  return answer
}

// The auth store keeps a connection pool open, so the commands end the process themselves.
const finish = (code: number) => process.exit(code)

export const registerUsers = (program: Command) => {
  const users = program.command('users').description('Manage the admin users of the project in the current directory')

  pinOptions(users.command('create').description('Create a user; the first user is always an admin. With organizations, they join the organization --organization names; without it none is chosen'))
    .argument('<email>')
    .option('--name <name>', 'display name')
    .option('--role <role>', 'role for users after the first (default: the project\'s default role; see `users roles`)')
    .option('--password-stdin', 'read the password from stdin', false)
    .option('--generate-password', 'generate a strong password and print it once', false)
    .option('--no-password', 'no password: the user signs in by emailed code, passkey or a sign-in provider')
    .option('--github-id <id>', 'link the user to this GitHub user id, so signing in with GitHub finds them whatever their address')
    .option('--org-role <role>', 'with --organization: owner, admin or member there (default member)')
    .option('--app-roles <roles>', 'with --organization: app roles there, comma separated')
    .addOption(new Option('--password <value>').hideHelp())
    .action(async (email: string, opts) => {
      const { readHidden, rejectPasswordArgument } = await import('./password')
      rejectPasswordArgument(opts.password)
      const [{ createMemberCommand }, api] = await Promise.all([import('./commands'), projectApi()])
      await createMemberCommand(
        api,
        {
          email,
          name: opts.name,
          role: opts.role,
          passwordStdin: opts.passwordStdin,
          generatePassword: opts.generatePassword,
          noPassword: opts.password === false,
          githubId: opts.githubId,
          organization: opts.organization,
          allOrganizations: opts.allOrganizations,
          orgRole: opts.orgRole,
          appRoles: opts.appRoles,
        },
        { stdin: process.stdin, prompt: readHidden },
        out,
      )
      finish(0)
    })

  pinOptions(users.command('delete').description('Delete a user (refuses the last admin)'))
    .argument('<email>')
    .option('--yes', 'skip the confirmation', false)
    .action(async (email: string, opts) => {
      const { deleteUserCommand } = await import('./manage')
      await deleteUserCommand(await projectApi(), { email, yes: opts.yes, organization: opts.organization, allOrganizations: opts.allOrganizations }, ask, out)
      finish(0)
    })

  pinOptions(users.command('set-role').description('Change a user\'s role, or several comma separated (refuses to demote the last admin)'))
    .argument('<email>')
    .argument('<role>')
    .action(async (email: string, role: string, opts) => {
      const { setRoleCommand } = await import('./manage')
      await setRoleCommand(await projectApi(), { email, role, organization: opts.organization, allOrganizations: opts.allOrganizations }, out)
      finish(0)
    })

  for (const disabled of [true, false]) {
    pinOptions(users.command(disabled ? 'disable' : 'enable').description(disabled ? 'Ban a user and revoke their sessions' : 'Lift a ban'))
      .argument('<email>')
      .action(async (email: string, opts) => {
        const { setDisabledInProject } = await import('./set-disabled')
        const { loadProjectModules } = await import('./load-auth')
        await setDisabledInProject(await loadAuth(), await loadProjectModules(process.cwd()), { email, disabled, organization: opts.organization, allOrganizations: opts.allOrganizations }, out)
        finish(0)
      })
  }

  users
    .command('consent')
    .description("Record a user's choice on analytics as the deployment got it, in the app's consent records: given or withdrawn, and where")
    .argument('<email>')
    .argument('<state>', 'given or withdrawn')
    .requiredOption('--source <text>', 'where the consent was given or withdrawn, such as "example.com sign-up, cookie banner v3"')
    .option('--at <time>', 'when, as an ISO time (default now)')
    .action(async (email: string, state: string, opts) => {
      const [{ consentCommand }, { recordUserConsent }, auth] = await Promise.all([import('./consent'), import('@protobase/server'), loadAuth()])
      // After the auth, which loads the project's env file with DATABASE_URL
      const db = await projectDb()
      await consentCommand((consent) => recordUserConsent(auth, db, consent), { email, state, source: opts.source, ...(opts.at !== undefined && { at: opts.at }) }, out)
      finish(0)
    })

  users
    .command('roles')
    .description('List the roles of the project (the first is admin)')
    .action(async () => {
      const { listRolesCommand } = await import('./commands')
      await listRolesCommand(await projectApi(), out)
      finish(0)
    })

  pinOptions(users.command('list').description('List users: email, role, creation date; with organizations, the members of the organization'))
    .action(async (opts) => {
      const { listUsersCommand } = await import('./commands')
      await listUsersCommand(await projectApi(), { organization: opts.organization, allOrganizations: opts.allOrganizations }, out)
      finish(0)
    })
}

// Prints only the token on stdout, so `$(protobase token me@example.com)` works in scripts.
export const registerToken = (program: Command) => {
  program
    .command('token')
    .description('Print a bearer token (JWT) for an existing user')
    .argument('<email>')
    .option('--ttl <duration>', 'lifetime: 30s, 15m, up to 24h', '15m')
    .option('--organization <slug|id>', 'with organizations, the one the token works in (default: where a new session starts)')
    .action(async (email: string, opts) => {
      const ttlSeconds = parseTtl(opts.ttl)
      const [{ issueToken }, auth] = await Promise.all([import('@protobase/server'), loadAuth()])
      const { token } = await issueToken(auth, { email, ttlSeconds, ...(opts.organization !== undefined && { organization: opts.organization }) })
      out(`${token}\n`)
      finish(0)
    })
}
