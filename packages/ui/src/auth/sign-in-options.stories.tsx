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

const guest: Partial<SignInFormProps> = {
  notices: [
    { text: 'You are a guest of **Acme**.\nYour access ends **tomorrow at 17:00**.\nSign in with the code from your email.' },
    { text: 'This is a demo of **Sales**.', place: 'bar', links: [{ label: 'Use this template', href: 'https://platform.example/templates/sales' }] },
  ],
}

/** A notice of several lines with parts in bold, and one in a bar across the top of the page, its button beside it. */
export const LinesAndBar: StoryObj<SignInFormProps> = {
  name: 'A notice of several lines, and one in a bar above the page (checks)',
  tags: ['play', '!dev'],
  args: { onSubmit: fn(), ...guest },
  render: (args) => <SignInForm {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const [bar, lines] = canvas.getAllByRole('note')
    // The bar comes first, above the page's card and its heading
    expect(bar).toHaveTextContent('This is a demo of Sales.')
    expect(within(bar!).getByText('Sales').tagName).toBe('STRONG')
    expect(within(bar!).getByRole('link', { name: 'Use this template' })).toBeVisible()
    expect(bar!.compareDocumentPosition(canvas.getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Three lines, each a paragraph, with their bold parts
    expect(lines!.querySelectorAll('p')).toHaveLength(3)
    expect(within(lines!).getByText('Acme').tagName).toBe('STRONG')
    expect(within(lines!).getByText('tomorrow at 17:00').tagName).toBe('STRONG')
  },
}

export const LinesAndBarOnPhone: StoryObj<SignInFormProps> = { ...LinesAndBar, name: 'A notice of several lines, and a bar, on a phone', tags: ['play', 'phone'] }
