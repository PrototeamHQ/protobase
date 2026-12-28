import type { Db } from '@protobase/query'
import { appPath } from '@protobase/schema'
import { decodeKey, encodeKey } from '@protobase/schema/internal'
import { toolKey } from '../assistant/records'
import type { AppPeople } from '../better-auth/organizations/app-people'
import type { Deps } from '../deps'
import { sendNotification } from '../notifications/send-notification'
import type { CallRecord } from './call-store'
import type { CallsService } from './calls-service-type'
import type { CallsOptions } from './calls-options'
import type { CallsRuntime } from './calls-runtime'

/** What calls reach of the rest of the app: their users' open pages, record channels, statuses and notifications. */
export type CallsWiring = {
  /** Tells these users' open pages that the calls ringing them changed. */
  tellRings: (db: Db, userIds: readonly string[]) => Promise<void>
  /** Tells a record's readers its calls changed (see `announceCalls`). */
  announce: (db: Db, record: CallRecord) => Promise<void>
  /** With `status`: who of these users is on do not disturb. */
  doNotDisturb?: (db: Db, userIds: readonly string[]) => Promise<Set<string>>
  /** With notifications: a ring is kept in the bell, and pushed to devices. */
  notifications: boolean
  /** The app's address, such as `https://chat.example.com`, which a ring's entry in the bell leads into. */
  origin?: string
  /** With organizations: a call's guest links are for the organization of its record, whose admin may turn them off. */
  organizations: boolean
  people?: AppPeople
}

/** An app's calls over its resources: the runtime loaded at the first use, so an app that never calls loads none of it. */
export const callsService = (deps: () => Deps, options: CallsOptions, wiring: CallsWiring): CallsService => {
  let runtime: Promise<CallsRuntime> | undefined
  const load = async () => {
    const [{ callsRuntime }, { ringer, ringMessage }, { sqlRingStore }, { recordOrganization }] = await Promise.all([import('./calls-runtime'), import('./ringer'), import('./ring-store'), import('./record-organization')])
    const { db, statementTimeoutMs, report, registry } = deps()
    const recordUrl = ({ resource, key }: { resource: string; key: string }) =>
      wiring.origin === undefined ? undefined : new URL(appPath({ kind: 'record', resource, key: decodeKey(key, registry.find(resource)!.keyTypes) }), wiring.origin).href
    const rings = ringer({
      store: sqlRingStore(db, wiring.tellRings),
      recordUrl,
      ...(wiring.people && { audience: wiring.people }),
      ...(wiring.doNotDisturb && { doNotDisturb: (userIds: readonly string[]) => wiring.doNotDisturb!(db, userIds) }),
      ...(wiring.notifications && {
        notify: ({ userIds, ...notification }) => sendNotification(db, { userIds, inbox: true }, ringMessage(notification)),
      }),
    })
    return callsRuntime({
      db,
      timeoutMs: statementTimeoutMs,
      options,
      report,
      rings,
      ...(wiring.organizations && { organizationOf: recordOrganization(registry) }),
      announce: (record) => wiring.announce(db, record),
    })
  }
  return {
    ...(wiring.people && { eligible: wiring.people.has }),
    runtime: () => (runtime ??= load()),
    recordOf: (resource, key) => {
      const found = toolKey(deps(), resource, key)
      return { resource: found.entry.name, key: encodeKey(found.key) }
    },
  }
}
