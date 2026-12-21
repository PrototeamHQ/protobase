// @protobase/ui/internal: what client code the hosting platform's own build bundles into the shell imports. No app
// imports it, and nothing here is a stable or documented API.
import type { InternalClient } from './internal-client'

export type { BeforeSignInProps, InternalClient } from './internal-client'
export { useApiToken } from '../auth/use-api-token'
export { buttonClass, type ButtonProps } from '../primitives/button'
export { ResponsiveDialog, type ResponsiveDialogProps } from '../primitives/responsive-dialog'
export { Segmented, type SegmentedOption, type SegmentedProps } from '../primitives/segmented'

/** Typed identity, for `export default defineInternalClient({ shellActions, beforeSignIn })` in the bundled module. */
export const defineInternalClient = (client: InternalClient) => client
