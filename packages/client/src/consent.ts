import { consentPath, type BannerChoice, type ConsentState } from '@protobase/schema/internal'
import type { Transport } from './transport'

export type { BannerChoice, ConsentState } from '@protobase/schema/internal'

/**
 * People's consent choices (`/api/consent`), in an app with analytics or consent records: `own` the signed-in
 * person's latest, `null` while they made none, `record` appends a choice as a cookie banner gives it, a visitor's too,
 * and `link` links a browser's choices from before sign-in to the person now signed in. Nothing changes or removes one.
 */
export const consentClient = (send: Transport) => ({
  own: async (): Promise<ConsentState | null> => ((await (await send({ method: 'GET', path: consentPath(''), system: true })).json()) as { consent: ConsentState | null }).consent,
  record: async (choice: BannerChoice): Promise<string> => ((await (await send({ method: 'POST', path: consentPath(''), system: true, body: choice })).json()) as { id: string }).id,
  link: async (consentId: string): Promise<ConsentState | null> => ((await (await send({ method: 'POST', path: consentPath('', 'link'), system: true, body: { consentId } })).json()) as { consent: ConsentState | null }).consent,
})

export type ConsentClient = ReturnType<typeof consentClient>
