import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withCamera } from './android-camera'
import { dataExtractionRules, dataExtractionRulesPath, withoutBackup } from './android-backup'
import { withAndroidSplash } from './android-splash'
import type { AppIconFiles } from './app-icon'
import type { RunCapacitor } from './capacitor'
import { copyGoogleServices } from './google-services'
import { withCameraUse, withLocalNetworking } from './info-plist'
import { withFreshInstall } from './ios-fresh-install'
import { type ApnsEnvironment, setUpIosPush } from './ios-push'
import { iosSplashImages } from './ios-app-icon'
import { withIosSplash } from './ios-splash'
import { withAppIcon, withProtobaseIcon, writeNativeFiles } from './native-icon'
import type { NativeFile } from './native-file'
import type { Platform } from './platform'
import type { SplashColors } from './splash-colors'

// The SPM template's Info.plist, which `cap add ios` writes.
const infoPlist = (ws: string) => path.join(ws, 'ios', 'App', 'App', 'Info.plist')

// The template's AppDelegate.swift.
const appDelegate = (ws: string) => path.join(ws, 'ios', 'App', 'App', 'AppDelegate.swift')

// The template's AndroidManifest.xml, which `cap add android` writes and never rewrites.
const androidManifest = (ws: string) => path.join(ws, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')

/**
 * Generates the platform's native project in the workspace from its capacitor.config.json and app files, replacing
 * the last one: it is never edited by hand. Its home-screen icon is the app's own in `icon`, or Protobase's without
 * one, and its splash screen the app's own splash image in `splashImage`, or without one that icon, on the background
 * in `splash`, light and dark, in place of Capacitor's logo. An Android app with push gets the
 * project's google-services.json from `googleServicesFrom`, an iOS app with push its entitlement in `apnsEnvironment` and
 * the token forwarding, and an iOS app calling the API over plain http may reach local addresses. With `camera`, which says what for, its pages may
 * ask for the camera. Android apps opt out
 * of backup and device transfer, and iOS apps start as a fresh install after a restore or a move, so nothing carries
 * over to another phone.
 */
export const generatePlatform = async (
  ws: string,
  platform: Platform,
  { cleartext, splash, splashImage, icon, googleServicesFrom, apnsEnvironment, camera }: { cleartext: boolean; splash: SplashColors; splashImage?: NativeFile[]; icon?: AppIconFiles; googleServicesFrom?: string; apnsEnvironment?: ApnsEnvironment; camera?: string },
  cap: RunCapacitor,
) => {
  await rm(path.join(ws, platform), { recursive: true, force: true })
  await cap(['add', platform])
  if (icon) await withAppIcon(ws, platform, icon.icon)
  else await withProtobaseIcon(ws, platform)
  if (platform === 'android') {
    await withAndroidSplash(ws, splash, splashImage)
    if (googleServicesFrom !== undefined) await copyGoogleServices(googleServicesFrom, ws)
    const manifest = withoutBackup(await readFile(androidManifest(ws), 'utf8'))
    await writeFile(androidManifest(ws), camera === undefined ? manifest : withCamera(manifest))
    const rules = path.join(ws, 'android', ...dataExtractionRulesPath)
    await mkdir(path.dirname(rules), { recursive: true })
    await writeFile(rules, dataExtractionRules)
    return
  }
  await withIosSplash(ws, splash, splashImage)
  // Android's splash draws the launcher icon itself; iOS's draws an image of it, which the app's own icon replaces.
  if (icon && !splashImage) await writeNativeFiles(ws, 'ios', icon.splash, iosSplashImages.map(([file]) => file))
  await writeFile(appDelegate(ws), withFreshInstall(await readFile(appDelegate(ws), 'utf8')))
  if (apnsEnvironment !== undefined) await setUpIosPush(ws, apnsEnvironment)
  if (camera !== undefined) await writeFile(infoPlist(ws), withCameraUse(await readFile(infoPlist(ws), 'utf8'), camera))
  if (!cleartext) return
  await writeFile(infoPlist(ws), withLocalNetworking(await readFile(infoPlist(ws), 'utf8')))
}
