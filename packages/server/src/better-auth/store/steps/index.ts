import type { ModuleId } from '../../names/modules'
import type { StoreNames } from '../store-names'
import { core } from './auth/001-core'
import { accountKeys } from './auth/002-account-keys'
import { userIndexes } from './auth/003-user-indexes'
import { verificationPatternIndex } from './auth/004-verification-pattern-index'
import { userNameSearch } from './auth/005-user-name-search'
import { dropVersionRecord } from './auth/006-drop-version-record'
import { tokenRevocations } from './auth/007-token-revocations'
import { organizationRevocations } from './auth/008-organization-revocations'
import { sessionSignIns } from './auth/009-session-sign-ins'
import { revocationTransactions } from './auth/010-revocation-transactions'
import { securityRevision } from './auth/011-security-revision'
import { mailSenders } from './mail-senders/001-mail-senders'
import { mailSenderNames } from './mail-senders/002-mail-sender-names'
import { senderAddressEvidence } from './mail-senders/003-sender-address-evidence'
import { senderVerifications } from './mail-senders/004-sender-verifications'
import { senderSharing } from './mail-senders/005-sender-sharing'
import { mcp } from './mcp/001-mcp'
import { sessionAudiences } from './mcp/002-session-audiences'
import { organizations } from './organizations/001-organizations'
import { organizationIndex } from './organizations/002-organization-index'
import { defaultOrganization } from './organizations/003-default-organization'
import { passkeys } from './passkeys/001-passkeys'
import { rpIdIndex } from './passkeys/002-rp-id-index'
import { personalAccessTokens } from './personal-access-tokens/001-personal-access-tokens'
import { platformDevices } from './platform-devices/001-platform-devices'
import { mcpDevices } from './platform-devices/002-mcp-devices'
import { signInPolicy } from './sign-in-policy/001-sign-in-policy'
import { staffSignIn } from './staff-sign-in/001-staff-sign-in'
import { staffSignInIndexes } from './staff-sign-in/002-staff-sign-in-indexes'
import { twoFactor } from './two-factor/001-two-factor'
import { migrationNames, type Step } from './step'

/** Each module's chain of steps, the only source of its tables: a new step goes last in its module's chain, with the next number. */
export const moduleSteps: Record<ModuleId, Step[]> = {
  auth: [core, accountKeys, userIndexes, verificationPatternIndex, userNameSearch, dropVersionRecord, tokenRevocations, organizationRevocations, sessionSignIns, revocationTransactions, securityRevision],
  two_factor: [twoFactor],
  passkeys: [passkeys, rpIdIndex],
  sign_in_policy: [signInPolicy],
  staff_sign_in: [staffSignIn, staffSignInIndexes],
  organizations: [organizations, organizationIndex, defaultOrganization],
  mcp: [mcp, sessionAudiences],
  personal_access_tokens: [personalAccessTokens],
  mail_senders: [mailSenders, mailSenderNames, senderAddressEvidence, senderVerifications, senderSharing],
  platform_devices: [platformDevices, mcpDevices],
}

/** The tables a step drops, by internal name, which no module declares any more. */
export const droppedTables = Object.values(moduleSteps).flatMap((steps) => steps.flatMap((step) => step.drops ?? []))

/** Those tables as the store's names name them, as SQL text: no older code reads them, so their drop takes nothing from it. */
export const droppedTableIds = (names: StoreNames) => droppedTables.map((internal) => String(migrationNames(names).former(internal)))
