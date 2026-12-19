import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { SignInForm, type SignInFormProps } from './sign-in-form'

// The sign-in page's options as the app's shell declares them: the form filled in with a demo account, and a notice
// above it with a link that opens in a new tab.

const meta = { title: 'Auth/Sign-in options', parameters: { layout: 'fullscreen' }, decorators: [(Story) => <div className="h-screen"><Story /></div>] } satisfies Meta
export default meta

const demo: Partial<SignInFormProps> = {
  prefill: { email: 'demo@example.com', password: 'demo-password' },
  notices: [{ text: 'This is a demo: sign in with the account filled in. Its data goes back to the seed each day at 03:00.', links: [{ label: 'Use this template', href: 'https://platform.example/templates/sales' }] }],
}

/** The form comes filled in, and signing in sends the shared account; what someone types replaces it. */
export const DemoSignIn: StoryObj<SignInFormProps> = {
  tags: ['play'],
  args: { onSubmit: fn(), ...demo },
  render: (args) => <SignInForm {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(canvas.getByRole('note')).toHaveTextContent('This is a demo: sign in with the account filled in.')
    const template = canvas.getByRole('link', { name: 'Use this template' })
    expect(template).toHaveAttribute('href', 'https://platform.example/templates/sales')
    expect(template).toHaveAttribute('target', '_blank')
    expect(canvas.getByLabelText('Email')).toHaveValue('demo@example.com')
    await userEvent.click(canvas.getByRole('button', { name: 'Sign in' }))
    expect(args.onSubmit).toHaveBeenCalledWith('demo@example.com', 'demo-password')
  },
}

/** On a phone the notice sits above the form, its link a full button under its line. */
export const DemoSignInOnPhone: StoryObj<SignInFormProps> = {
  ...DemoSignIn,
  tags: ['play', 'phone'],
}
