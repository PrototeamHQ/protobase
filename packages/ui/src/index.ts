// The admin app, for a host that mounts it on a page of its own, such as `protobase build`'s shell does.
export { App, type AppProps } from './app'
// The pieces of the sign-in pages, for a host's own pages that look like the app's; `@protobase/ui/styles.css` styles them,
// and `showTextsIn` loads their texts in a language and draws them in it.
export { AuthLayout, type AuthLayoutProps } from './auth/auth-layout'
export { CodeForm, type CodeFormProps } from './auth/code-form'
export { ResendCodeButton, type ResendCodeButtonProps } from './auth/resend-code-button'
export { showTextsIn } from './locale/messages'
// The connect page's guard against clickjacking and click-through, for a host's own consent screen to arm its Allow the same way.
export { allowDelayMs, isFramed, useArmedAfterFocus, useGuardedPress } from './connect/interaction-guard'
// The events the app tells the page it runs in, such as a native app's.
export { logoTapEvent } from './app-shell/logo-tap'
export { signedOutEvent } from './app-shell/signed-out'
export { uiReadyEvent } from './app/ui-ready'
export { closeSidebarEvent } from './app-shell/close-sidebar'
