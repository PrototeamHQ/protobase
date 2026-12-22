import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

/**
 * What it holds, such as the buttons that change a person's passkeys and two-step sign-in, usable only once the person
 * confirmed it's them with a passkey, their authenticator app's code or an emailed code, in the last `minutes` (15 by
 * default). Until then it asks for that above what it holds, which shows but takes no input. It guards nothing on the
 * server: what its actions call needs a recent strong sign-in of its own, as a function's `strongSignIn` asks.
 */
/**
 * `title` and `why` are its confirmation's words in place of "Confirm it's you" and why, `confirmed` the line once
 * confirmed, `{minutes}` how long it holds; `place` `after` asks under what it holds, such as below a Password section.
 */
export type StepUpProps = Styled & {
  minutes?: number
  title?: string
  why?: string
  confirmed?: string
  place?: 'after'
  words?: StepUpWords
  /** `line`: one plain line, its title alone, in place of a named box with a why line. */
  look?: 'line'
  /** `first`: Send another right after the line that a code was sent, before the code. */
  resend?: 'first'
  /**
   * `false`: no emailed confirmation code, so an account without a passkey or an authenticator is asked nothing;
   * `always`: where the app sends mail, an account with two-step sign-in is offered its emailed code even when it has an
   * authenticator app too.
   */
  byEmail?: false | 'always'
  /** Reads whether the person confirmed, and what they confirm with, again every so many seconds, so a passkey or an authenticator added in another part of the page asks without a reload. */
  rereads?: number
  children?: LayoutChildren
}

/**
 * The app's own words for what its confirmation asks with, each in place of Protobase's: the passkey button
 * (`usePasskey`), the authenticator code's label (`authenticatorCode`), the buttons that email a code and send another
 * (`emailCode`, `emailNewCode`), the line once one is sent (`codeSent`, `{minutes}` how long it works), the emailed
 * code's label (`emailedCode`), Confirm (`confirm`), the email buttons' text while they send (`emailing`), and what it
 * says when a passkey or a code does not work (`passkeyRefused`, `codeRefused`), such as "That passkey did not work.",
 * or an authenticator's or an emailed code apart (`authenticatorRefused`, `emailedRefused`), each in place of `codeRefused`.
 */
export type StepUpWords = Partial<Record<(typeof stepUpWordKeys)[number], string>>

/** The words a `StepUp`'s `words` may give, by name. */
export const stepUpWordKeys = ['usePasskey', 'authenticatorCode', 'emailCode', 'emailNewCode', 'emailing', 'codeSent', 'emailedCode', 'confirm', 'passkeyRefused', 'codeRefused', 'authenticatorRefused', 'emailedRefused'] as const

export const StepUp = defineBlock<StepUpProps>('StepUp', false)
