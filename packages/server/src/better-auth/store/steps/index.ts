import type { ModuleId } from '../../names/modules'
import { core } from './auth/001-core'
import { accountKeys } from './auth/002-account-keys'
import { userIndexes } from './auth/003-user-indexes'
import { verificationPatternIndex } from './auth/004-verification-pattern-index'
import { userNameSearch } from './auth/005-user-name-search'
import { tokenRevocations } from './auth/007-token-revocations'
import { organizationRevocations } from './auth/008-organization-revocations'
import { sessionSignIns } from './auth/009-session-sign-ins'
import { revocationTransactions } from './auth/010-revocation-transactions'
import { mailSenders } from './mail-senders/001-mail-senders'
import { mailSenderNames } from './mail-senders/002-mail-sender-names'
import { senderAddressEvidence } from './mail-senders/003-sender-address-evidence'
import { senderVerifications } from './mail-senders/004-sender-verifications'
import { senderSharing } from './mail-senders/005-sender-sharing'
import { senderSharingOrganization } from './mail-senders/006-sender-sharing-organization'
import { mcp } from './mcp/001-mcp'
import { sessionAudiences } from './mcp/002-session-audiences'
import { organizations } from './organizations/001-organizations'
import { organizationIndex } from './organizations/002-organization-index'
import { defaultOrganization } from './organizations/003-default-organization'
import { passkeys } from './passkeys/001-passkeys'
import { rpIdIndex } from './passkeys/002-rp-id-index'
import { personalAccessTokens } from './personal-access-tokens/001-personal-access-tokens'
import { platformDevices } from './platform-devices/001-platform-devices'
import { signInPolicy } from './sign-in-policy/001-sign-in-policy'
import { staffSignIn } from './staff-sign-in/001-staff-sign-in'
import { staffSignInIndexes } from './staff-sign-in/002-staff-sign-in-indexes'
import { twoFactor } from './two-factor/001-two-factor'
import type { Step } from './step'

// Step numbers are persisted in auth_steps and in project snapshots. Never reuse a retired number.
const reserved: Step = { step: 6, name: 'reserved', title: 'Reserved step', tables: [], statements: () => [] }

/** Each module's chain of steps, the only source of its tables: a new step goes last in its module's chain, with the next number. */
export const moduleSteps: Record<ModuleId, Step[]> = {
  auth: [core, accountKeys, userIndexes, verificationPatternIndex, userNameSearch, reserved, tokenRevocations, organizationRevocations, sessionSignIns, revocationTransactions],
  two_factor: [twoFactor],
  passkeys: [passkeys, rpIdIndex],
  sign_in_policy: [signInPolicy],
  staff_sign_in: [staffSignIn, staffSignInIndexes],
  organizations: [organizations, organizationIndex, defaultOrganization],
  mcp: [mcp, sessionAudiences],
  personal_access_tokens: [personalAccessTokens],
  mail_senders: [mailSenders, mailSenderNames, senderAddressEvidence, senderVerifications, senderSharing, senderSharingOrganization],
  platform_devices: [platformDevices],
}
