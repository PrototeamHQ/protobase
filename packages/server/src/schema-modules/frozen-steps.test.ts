import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { notificationsTargets } from '../notifications/notifications-targets'
import { schemaModules, type SchemaModuleId } from './modules'
import type { ModuleNames } from './schema-module'

// Names each module's steps are written with here; the default ones the config gives.
const notifications = notificationsTargets({}, undefined)
const names: Record<SchemaModuleId, ModuleNames> = {
  jobs: {},
  record_grants: { member: '"auth"."member"', id: 'text' },
  mail_feedback: {},
  computed: {},
  changes: { schema: 'changes' },
  change_stream: { schema: 'changes' },
  history: { schema: 'changes' },
  derived: {},
  effects: { changes: 'changes' },
  sync: {},
  comments: {},
  webhooks: { schema: 'webhooks', changes: 'changes' },
  webhook_delivery_log: { schema: 'webhooks' },
  workflows: { schema: 'workflows' },
  workflow_storage: { schema: 'workflows' },
  workflow_custom_steps: { schema: 'workflows' },
  notification_devices: notifications.notification_devices!.names,
  notification_history: notifications.notification_history!.names,
  status: { schema: 'status', table: 'statuses', users: '"auth"."user"', user_id_type: 'text' },
  calls: {},
  relay: { sessions: '"auth"."session"', session_expires_at: '"expires_at"', revisions: '"auth"."token_revision"', revision: '"rev"' },
  realtime_relay: {},
  realtime_broadcasts: {},
  live_access: {},
  channel_sends: {},
  user_tables: {},
  unsubscribes: {},
  query: {},
  limits: {},
  assistant: {},
  consent: {},
  function_privileges: {},
}

// The SHA-256 of each step's statements, by module and step. Steps that call builders shared with other code, such as
// the workflows' tables, are pinned here so an edit to one of them fails this test.
const pinned: Record<string, string> = {
  'record_grants 1': '092c365f47c26430',
  'jobs 1': '5b539ac15e3656f8',
  'mail_feedback 1': 'be4f83f7805e3736',
  'computed 1': '847f661dba56a7b8',
  'changes 1': '5889c9ed5e886936',
  'change_stream 1': 'cd0d9a8a8cf0c08c',
  'history 1': '43a670bbef1d4916',
  'history 2': '49488e5762916cfb',
  'comments 1': '12e989b42111e36b',
  'webhooks 1': '72e2929c874f211f',
  'webhook_delivery_log 1': '27c83604d0ff8f46',
  'webhook_delivery_log 2': 'ff6c185f71b216d9',
  'workflows 1': '8415d6a249c3a621',
  'workflow_storage 1': 'ad32f20da1b4cbf7',
  'workflow_custom_steps 1': '9f4813440406f27c',
  'workflow_custom_steps 2': '0498244d509b1cb0',
  'notification_devices 1': 'fa32cb6858f782fa',
  'notification_history 1': '3e7f2dff386f3b13',
  'status 1': 'df66cb640ee3510b',
  'calls 1': '6203854787c707ff',
  'calls 2': '4006b664d06319be',
  'relay 1': '3cc7f6bbecb6ec6a',
  'relay 2': '026cc6e0031a076c',
  'realtime_relay 1': '6aa1b53f38794eeb',
  'realtime_broadcasts 1': 'b765b14e2ff144c6',
  'live_access 1': '1998d3db601c673d',
  'channel_sends 1': 'a28df48b0ec89ee7',
  'derived 1': 'ce48df951c75a615',
  'derived 2': 'dc47fa8bd9597e86',
  'effects 1': 'dd51958469eedb45',
  'sync 1': '823f783d95e46ba9',
  'sync 2': 'f738334f9bc61aa2',
  'sync 3': '2eaee25d94f92edc',
  'user_tables 1': '11c037437f43c712',
  'user_tables 2': '08cdd19a09723867',
  'unsubscribes 1': 'e4eaab53ba7582c7',
  'query 1': '2d150fd084bd7092',
  'limits 1': '2f88df5f25e4b757',
  'limits 2': '28a71d69aae67efa',
  'assistant 1': '95540cb264167b3f',
  'consent 1': 'fea58237231a8ca0',
  'function_privileges 1': '3d6c60211fc22060',
}

const digests = () =>
  Object.fromEntries(
    (Object.keys(schemaModules) as SchemaModuleId[]).flatMap((id) => schemaModules[id].steps.map(({ step, sql }) => [`${id} ${step}`, createHash('sha256').update(sql(names[id])).digest('hex').slice(0, 16)])),
  )

describe('the steps of the schema modules', () => {
  it('stay as they were released', () => {
    expect(
      digests(),
      'A step changed. Once released, a step never changes: copy its statements as they were into a frozen file the step reads, and write the change as a step of its own. A step not released yet may change: update its digest here.',
    ).toEqual(pinned)
  })
})
