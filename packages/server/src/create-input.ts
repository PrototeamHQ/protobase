import { checkMailSenders } from './personal-mail/check-mail-senders'
import type { Db } from '@protobase/query'
import { attachFiles } from './files/attach'
import { checkPicks } from './picks'
import { writableFields, type RequestAccess } from './request-access'
import { tenantScope } from './tenant'
import type { Row } from './types'
import { checkRules, validateFields } from './validate-body'

// `.own` on create: a resource with an owner field, whose create rule is limited to rows, is created owned by the caller.
const withOwner = (access: RequestAccess, values: Row) => {
  const { owner } = access.full
  const caller = access.session.user.id
  if (!owner || !access.resolved.rowFilter.create || values[owner] !== undefined || caller === undefined) return values
  return { ...values, [owner]: caller }
}

/**
 * A create's values as the caller sent them, checked and ready for `.prepare()`: owner, validation, `.validate()` rules,
 * mail senders, picked records and files; with the tenant's values the server adds. `trx` is the write's transaction,
 * for one that is in it.
 */
export const createInput = async (access: RequestAccess, body: unknown, trx?: Db) => {
  const { entry, full } = access
  const scope = tenantScope(entry, access.session)
  const tenantValues: Row = full.tenant && scope ? { [full.tenant]: scope.tenantValue } : {}
  // The owner is preset before validation when the caller may write it (it counts as given), otherwise set afterwards.
  const preset = typeof body === 'object' && body !== null && !Array.isArray(body) && writableFields(access, 'create').includes(full.owner ?? '')
    ? withOwner(access, body as Row)
    : body
  // The rules see the mail senders as they are stored.
  const checked = checkRules(access, 'create', await checkPicks(access, await checkMailSenders(access, validateFields(access, 'create', preset)), undefined, trx), tenantValues)
  return { values: await attachFiles(access, withOwner(access, checked)), tenantValues }
}
