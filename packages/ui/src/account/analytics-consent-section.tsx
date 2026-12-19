import { buttonClass } from '../primitives/button'
import { AccountSection } from './account-section'
import { text } from './messages'

/** Links to the deployment's own page where the signed-in person manages their consent to analytics. */
export const AnalyticsConsentSection = ({ consentUrl }: { consentUrl: string }) => (
  <AccountSection title={text('analyticsConsent')} description={text('analyticsConsentDescription')}>
    <a href={consentUrl} className={buttonClass()}>
      {text('manageAnalyticsConsent')}
    </a>
  </AccountSection>
)
