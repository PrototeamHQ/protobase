import type { MobileConfig } from '@protobase/server'
import { appIdProblem, isAppId } from './app-id'
import { packageNameProblem } from './package-name'
import { pinnedProblem } from './pinned-packages'
import { checkSplashConfig } from './splash-config'
import { updaterPublicKey } from './public-key'

export const noMobileSection = "This project has no mobile section: add `mobile: { appId: 'com.example.app' }` to the default export of protobase.config.ts"

// Plugin specs fetched over a transport anyone on the network path could swap the code on.
const unauthenticated = /^(?:http:|git:|git\+http:)/i

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The project's `mobile` section, checked: an error says what to add or fix. */
export const checkMobileConfig = (value: unknown): MobileConfig => {
  if (value === undefined) throw new Error(noMobileSection)
  if (!isRecord(value)) throw new Error('mobile in protobase.config.ts must be an object such as { appId: \'com.example.app\' }')
  const { appId, plugins, publicKey, icon, splash, camera } = value
  if (!isAppId(appId)) throw new Error(appIdProblem(appId))
  if (publicKey !== undefined) updaterPublicKey(publicKey)
  if (icon !== undefined && (typeof icon !== 'string' || icon === '')) throw new Error("mobile.icon must be the path of the app's icon from the project's folder, such as 'icon.png'")
  if (camera !== undefined && (typeof camera !== 'string' || camera.trim() === '')) throw new Error("mobile.camera must say what the app uses the camera for, such as 'Scans the codes on your parts'")
  const key = { ...(publicKey !== undefined && { publicKey: publicKey as string }), ...(icon !== undefined && { icon }), ...(splash !== undefined && { splash: checkSplashConfig(splash) }), ...(camera !== undefined && { camera }) }
  if (plugins === undefined) return { appId, ...key }
  if (!isRecord(plugins) || Object.values(plugins).some((spec) => typeof spec !== 'string')) {
    throw new Error("mobile.plugins must map each plugin's npm name to a version range, such as { '@capacitor/camera': '^8.0.0' }")
  }
  for (const [name, spec] of Object.entries(plugins as Record<string, string>)) {
    const problem = packageNameProblem(name) ?? pinnedProblem(name)
    if (problem) throw new Error(problem)
    if (unauthenticated.test(spec)) throw new Error(`mobile.plugins installs ${name} from ${spec}, over a connection that is not secure: use a version range, https or git+https`)
  }
  return { appId, plugins: plugins as Record<string, string>, ...key }
}
