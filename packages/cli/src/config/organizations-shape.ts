import type { ProtobaseConfig } from '@protobase/config'

type Organizations = NonNullable<Exclude<ProtobaseConfig['auth'], false | undefined>['organizations']>

/**
 * `auth.organizations` as a Protobase before 0.130 took it, `true` or its options without `enabled`, in the current
 * shape: organizations on, with those options. Any other value is left as it is, for `organizationsEnabled` to refuse.
 * Compatibility, to remove at 1.0.
 */
export const currentOrganizations = (organizations: unknown) => {
  if (organizations === true) return { enabled: true } as Organizations
  if (typeof organizations !== 'object' || organizations === null || Array.isArray(organizations) || 'enabled' in organizations) return organizations as Organizations | undefined
  return { enabled: true, ...organizations } as Organizations
}
