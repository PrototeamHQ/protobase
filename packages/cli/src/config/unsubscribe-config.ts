import { AppError } from '@protobase/server/internal/config'
import type { MergedConfig } from './merge-config'

/** Whether bulk mail carries a one-click unsubscribe. */
export const unsubscribeOn = (config: Pick<MergedConfig, 'unsubscribe'>) => config.unsubscribe === true

/** The unsubscribe `createAdmin` takes: its links are on the app's public URL, which it needs. */
export const projectUnsubscribe = (config: Pick<MergedConfig, 'unsubscribe' | 'url'>) => {
  if (!unsubscribeOn(config)) return
  if (!config.url) throw new AppError("unsubscribe links bulk mail to the app's public URL: set PROTOBASE_URL, such as https://admin.example.com, or url in protobase.config.ts")
  return { appUrl: config.url }
}
