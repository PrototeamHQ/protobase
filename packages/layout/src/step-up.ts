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
export type StepUpProps = Styled & { minutes?: number; title?: string; why?: string; confirmed?: string; place?: 'after'; children?: LayoutChildren }

export const StepUp = defineBlock<StepUpProps>('StepUp', false)
