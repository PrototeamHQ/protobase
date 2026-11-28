import { sql } from 'kysely'
import type { AdminAuth } from '../better-auth/create-auth'
import type { Deps } from '../deps'
import { betterAuthOwnerRoles } from '../webhooks/table/owner-roles'
import { runInputCheck } from './input-limits'
import { secretRedactor } from '@protobase/workflows'
import { workflowSecrets, workflowsCustomStepsOn, workflowsRunnerSettings, workflowsSchema, workflowsStorage, workflowsTraceMode, type WorkflowsOptions } from './options'
import { storageConfigurationHook, storageEndpointCheck } from './storage/configuration-hook'
import { readTrace, traceSink } from './trace-sink'
import { workflowSaveHook } from './save-hook'
import { workflowsRunner } from './segment-job'
import { postgresStepCache } from './cache/step-cache-store'
import { secretFingerprints } from './cache/secret-fingerprints'
import { runStartHook } from './start-hook'
import { hookRoute } from './hooks/hook-route'
import { issueRoute } from './hooks/issue-route'
import { workflowDeleteHook } from './triggers/delete-hook'
import { triggerJobs } from './triggers/trigger-jobs'
import { workflowTypes } from './workflow-types'
import { betterAuthConnectionAccounts } from './connections/connection-accounts'
import { connectionWiring } from './connections/connection-wiring'
import { connectionUses } from './connections/connection-uses'
import { connectionTriggers } from './connections/connection-triggers'
import { connectionRevocations } from './connections/connection-revocations'
import { connectionRelease } from './connections/connection-release'
import type { TokenAuth } from '../personal-mail/linked-accounts'
import type { Locale } from '@protobase/schema/internal'
import { connectionTexts } from './connections/connection-texts'
import { traceJoining } from './trace-joining'
import { taskRoute } from './tasks/task-route'
import { answerTaskAs } from './tasks/answer-as'
import { customStepSaveHook } from './custom-steps/custom-step-hook'
import { customStepTypes } from './custom-steps/custom-step-types'
import { customStepRunners } from './runners/runners'
import { runnersOnline, startCustomStepTest } from './custom-steps/custom-step-tests'
import type { CustomStepService } from './mcp/custom-step-tools'
import type { MailTemplate } from '../mail/template/define-template'
import { mailingApp } from '../mail/mailing-app'
import { shownAppName } from '../app-name'

/**
 * What `createAdmin` needs for `workflows`: the hooks that check saves and start runs, the check of a run's input before
 * it is validated, the app's trigger and step types, the segment and trigger jobs, the routing of changes to
 * ready triggers, and the segment job, whose step types act on records as each workflow's last editor (from Better
 * Auth unless the options say otherwise), and which keeps runs' traces in the private file provider. With custom steps
 * on, the hook that checks their manifests and keeps their versions, each tenant's custom step types
 * (`customTypes`), which its saves, its type list and its checks take, and the runners that run them: their calls
 * (`routes.runners`) and install script (`routes.runnerInstall`), the registration tokens a runner's editor issues, and
 * the job that ends a runner's lease, with what the MCP tools of custom steps need beside their records
 * (`customSteps`): a version's test run, the runners online and a runner's registration token; `stop` answers the runners' claims held open, as the process closes.
 * `templates` are the app's email templates, which `app:mail.template` sends as from the app, on its first origin.
 */
export const workflowEngine = (options: WorkflowsOptions, deps: () => Deps, auth?: AdminAuth, locale?: Locale, templates: readonly MailTemplate<object>[] = []) => {
  const schema = workflowsSchema(options)
  const roles = options.savedByRoles ?? (auth && betterAuthOwnerRoles(auth))
  if (!roles) throw new Error("workflows act on records as each workflow's last editor, with their current roles: give the config `auth` (Better Auth), or `workflows.savedByRoles`")
  const env = globalThis.process?.env ?? {}
  const secrets = workflowSecrets(options, env)
  const types = workflowTypes(options.plugins, (name) => deps().registry.find(name)?.model, auth?.connectionSupport, templates, locale)
  const appName = shownAppName(auth, env)
  const mailTemplates = { list: templates, app: auth?.origins[0] ? mailingApp({ appName, baseURL: auth.origins[0] }) : { name: appName, url: '' } }
  const accounts = auth && betterAuthConnectionAccounts(auth as unknown as TokenAuth)
  const text = connectionTexts(locale)
  const connections = connectionWiring({ deps, schema, roles, accounts, plugins: types.plugins, connectionOf: types.connections, text, ...(auth && auth.personalMail.length > 0 && { personalMailer: auth.personalMailer }) })
  const storage = workflowsStorage(options)
  const custom = workflowsCustomStepsOn(options) ? customStepTypes(schema) : undefined
  const runnerSettings = workflowsRunnerSettings(options)
  // Jobs' arguments are sealed with the app's secret: Better Auth's, with the ones it rotated through, else PROTOBASE_SECRET.
  const sealKey = auth ? auth.secretKey : env.PROTOBASE_SECRET ? async () => env.PROTOBASE_SECRET! : undefined
  if (custom && !sealKey) throw new Error("workflows.customSteps seals the arguments of custom steps' jobs with the app's secret: give the config `auth`, or set PROTOBASE_SECRET")
  // A runner's completion answers its job's Task by its token's hash, as an outside executor's answer by its token.
  const allowPrivateAddresses = Boolean(options.allowPrivateAddresses)
  const input = { deps, schema, roles, locale, allowPrivateAddresses, storage, templates: mailTemplates, connect: connections.trigger }
  // Its files are read and stored as the run's storage steps do, as the run's last editor.
  const runners = custom && customStepRunners({ deps, schema, settings: runnerSettings, secrets: Object.values(secrets), key: sealKey!, answer: (hash, answer) => answerTaskByHash(hash, answer), storage: input, origin: () => auth?.origins[0] })
  const cache = postgresStepCache(() => deps().db, schema, secretFingerprints(secrets, env.PROTOBASE_SECRET), roles)
  const files = () => deps().files
  const trace = traceSink({ files, joining: traceJoining(() => deps().db, schema), report: (error) => deps().report(error) })
  const { runner, job, tokens } = workflowsRunner({ schema, tasks: (context) => types.tasks(input, context.mail, connections.step, connections.mailbox), secrets, cache, trace, traceMode: workflowsTraceMode(options), roles, ...(runners && { customSteps: runners.queue }) })
  const redactor = secretRedactor(Object.values(secrets))
  // Only the types a save takes: a trigger of a type no longer available, as after an app update, does nothing.
  const usable = <T>(found: Map<string, T>) => (type: string) => (types.check.triggers[type] ? found.get(type) : undefined)
  const triggers = triggerJobs({
    ...input,
    declared: (type) => types.ready.get(type),
    readyTypes: [...types.ready.keys()].filter((id) => types.check.triggers[id] !== undefined),
    polling: usable(types.polling),
    webhooks: usable(types.webhooks),
    redact: redactor.text,
    origin: () => auth?.origins[0],
    systemPath: () => deps().systemPath,
  }, text, { webhooks: (type) => types.webhooks.get(type), connect: connections.stopping })
  // Linking an account again resumes its triggers; disconnecting it stops them, and queues a revocation the provider did not take.
  // The account page lists what uses each one.
  const revocations = auth && auth.connections.declared.length > 0 ? connectionRevocations(schema, auth.connections.revokeSealed) : undefined
  auth?.connections.events.set({
    ...connectionTriggers(() => deps().db, schema, triggers, text),
    uses: connectionUses({ deps, schema, roles }),
    ...connectionRelease({ db: () => deps().db, revocations, report: (error) => deps().report(error) }),
  })
  const webhooks = usable(types.webhooks)
  const issue = { deps, schema, webhooks, origin: () => auth?.origins[0] }
  // An outside executor's answer to a waiting Task, which its token alone admits, and the same as a signed-in caller. The
  // answer and the run's wake commit together, so an answer whose wake failed is not kept and may be sent again.
  const answerTask = (token: string, answer: Parameters<typeof runner.answerTask>[2]) => deps().db.transaction().execute((trx) => runner.answerTask(trx, token, answer))
  const answerTaskByHash = (hash: string, answer: Parameters<typeof runner.answerTask>[2]) => deps().db.transaction().execute((trx) => runner.answerTaskByHash(trx, hash, answer))
  // The public webhook address, where a caller who may change a workflow issues its URL or a runner's registration
  // token, the waiting Tasks' answers, and the runners' calls.
  const routes = {
    tasks: () => taskRoute({ limiter: deps().limiter, answer: answerTask, report: (error) => deps().report(error) }),
    hooks: () => hookRoute({ db: deps().db, limiter: deps().limiter, schema, webhooks, webhookTypes: () => [...types.webhooks.keys()].filter((id) => webhooks(id)), files: () => deps().files, report: (error) => deps().report(error), redact: redactor.text }),
    issue: () => {
      const app = issueRoute(issue)
      if (runners) app.route('/runners', runners.registration())
      return app
    },
    ...(runners && { runners: runners.route, runnerInstall: runners.install }),
  }
  const customTypes = custom && ((tenant: unknown) => custom(deps().db, tenant))
  // What the MCP tools of custom steps do beyond their records: test runs, the runners online, registration tokens.
  const customSteps: CustomStepService | undefined = runners && {
    test: (session, step, input) => startCustomStepTest(deps, schema, runner, session, step, input),
    online: (tenant) => runnersOnline(deps().db, schema, tenant),
    register: (session, id, origin) => runners.issue(session, id, origin),
    mayIssue: (session) => runners.mayIssue(session),
  }
  return { routes, issue, answerTask: answerTaskAs(deps, tokens, answerTask), customTypes, customSteps, hooks: [workflowSaveHook(schema, types.checkFor, triggers, connections.consent, custom), workflowDeleteHook(schema, triggers), runStartHook(runner, deps, schema), ...(storage ? [storageConfigurationHook(storage)] : []), ...(custom ? [customStepSaveHook(schema)] : []), ...(runners ? runners.hooks : [])], writeChecks: [runInputCheck, ...(storage ? [storageEndpointCheck(storage, allowPrivateAddresses)] : [])], jobs: [job, ...triggers.jobs, ...(revocations ? [revocations.job] : []), ...(runners ? runners.jobs : [])], onChanges: triggers.onChanges, types, readTrace: (runId: string) => readTrace(files(), runId), stop: async () => void (runners && (await runners.stop())) }
}
