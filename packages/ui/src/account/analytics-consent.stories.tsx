import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { AnalyticsConsentSection } from './analytics-consent-section'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = {
  title: 'Account blocks/Analytics consent',
  parameters: { viewport: { options: viewports } },
  decorators: [(Story) => <div className="flex max-w-3xl flex-col gap-4 bg-surface p-6"><Story /></div>],
} satisfies Meta
export default meta

/** The link to the deployment's consent page, a real link that opens in a new tab like any other. */
export const AnalyticsConsent: StoryObj = {
  tags: ['play'],
  render: () => <AnalyticsConsentSection consentUrl="https://example.com/privacy/consent" />,
  play: async ({ canvasElement }) => {
    const section = within(await within(canvasElement).findByRole('region', { name: 'Analytics' }))
    expect(section.getByRole('link', { name: 'Manage analytics consent' })).toHaveAttribute('href', 'https://example.com/privacy/consent')
  },
}

export const Phone: StoryObj = { ...AnalyticsConsent, name: 'Analytics consent, on a phone', globals: { viewport: { value: 'mobile360' } } }
