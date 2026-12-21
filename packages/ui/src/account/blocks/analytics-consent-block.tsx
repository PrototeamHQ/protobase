import { useAdminMeta } from '../../app/meta-gate'
import { AnalyticsConsentSection } from '../analytics-consent-section'

/** The `AnalyticsConsent` block: the link to the deployment's consent page, which the account page leaves out without one. */
export const AnalyticsConsentBlock = () => {
  const consentUrl = useAdminMeta().analytics?.consentUrl
  if (!consentUrl) return null
  return <AnalyticsConsentSection consentUrl={consentUrl} />
}
