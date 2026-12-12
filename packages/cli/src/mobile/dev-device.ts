import type { DevDevice } from '../dev/command'

/** The options `protobase dev` takes to also run the app: `--ios` or `--android`, and the device flags. */
export type DevDeviceOpts = { ios?: boolean; android?: boolean; target?: string; team?: string }

/**
 * The app `protobase dev --ios` or `--android` also runs, as `ios dev` and `android dev` run it; `undefined` for plain
 * `protobase dev`, which takes no device flag.
 */
export const devDevice = ({ ios, android, target, team }: DevDeviceOpts): DevDevice | undefined => {
  if (ios && android) throw new Error('Pass --ios or --android, not both: protobase dev runs one app')
  const platform = ios ? 'ios' : android ? 'android' : undefined
  if (!platform) {
    if (target || team) throw new Error(`${target ? '--target' : '--team'} is for the app protobase dev runs: pass it with --ios or --android`)
    return
  }
  if (platform === 'android' && team) throw new Error('--team is for iOS: Android runs the app signed with its debug key')
  return { platform, ...(target && { target }), ...(team && { team }) }
}
