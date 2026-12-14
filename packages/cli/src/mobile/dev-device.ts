import type { DevDevice } from '../dev/command'

/** The options `protobase dev` takes to also run the app: `--ios` or `--android`, and `--target`. */
export type DevDeviceOpts = { ios?: boolean; android?: boolean; target?: string }

/**
 * The app `protobase dev --ios` or `--android` also runs, as `ios dev` and `android dev` run it; `undefined` for plain
 * `protobase dev`, which takes no `--target`.
 */
export const devDevice = ({ ios, android, target }: DevDeviceOpts): DevDevice | undefined => {
  if (ios && android) throw new Error('Pass --ios or --android, not both: protobase dev runs one app')
  const platform = ios ? 'ios' : android ? 'android' : undefined
  if (!platform) {
    if (target) throw new Error('--target is for the app protobase dev runs: pass it with --ios or --android')
    return
  }
  return { platform, ...(target && { target }) }
}
