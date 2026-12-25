import type { ViewModel } from '@protobase/schema'
import type { AppPeople } from './app-people'

/** The nonempty set of configured roles whose holders belong to the app-wide people audience. */
export const peopleRoles = (input: readonly string[] | undefined, roles: readonly string[]): readonly string[] | undefined => {
  if (input === undefined) return
  if (!Array.isArray(input) || input.length === 0) throw new Error('auth.people needs at least one role from auth.roles')
  const unknown = input.findIndex((role) => !roles.includes(role))
  if (unknown !== -1) throw new Error(`auth.people names ${JSON.stringify(input[unknown])}, which is not an app role. Choose from ${roles.join(', ')}`)
  return [...new Set(input)].sort()
}

/** What to configure when an app asks to use its people without an organization membership table. */
export const needsPeople = (feature: string) => new Error(`${feature} needs auth.people with organizations off. Add the roles that can see the people directory, such as auth: { people: ['staff'] }, using your app's own roles.`)

/** The first feature that needs the people audience, with its config location. */
export const peopleFeature = (views: readonly ViewModel[], channels: Record<string, { members?: object }> | undefined, status: unknown, calls: unknown) => {
  const shared = Object.entries(channels ?? {}).find(([, { members }]) => members && 'organization' in members && members.organization === 'when-null')
  if (shared) return `realtime.relay.channels.${shared[0]}.members.organization`
  for (const view of views) {
    const field = Object.entries(view.fields).find(([, hints]) => hints.widget?.name === 'members')
    if (field) return `The members field ${view.resource}.${field[0]}`
    if (view.titleFrom && 'members' in view.titleFrom && view.titleFrom.members) return `The members title of ${view.resource}`
    const page = view.record
    if (page && 'conversation' in page && page.conversation.members) return `The conversation members of ${view.resource}`
  }
  if (status) return 'status'
  if (calls) return 'calls'
}

/** Checks the config alone, then the actual pin once the app can read its database. */
export const checkPeople = (feature: string | undefined, people: Pick<AppPeople, 'available'> | undefined) => {
  if (feature === undefined) return async () => {}
  if (!people) throw needsPeople(feature)
  return async () => {
    if (!(await people.available())) throw needsPeople(feature)
  }
}
