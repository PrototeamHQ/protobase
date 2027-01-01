---
title: A mobile app
description: Run a Protobase app on iOS and Android and build signed store releases from a mobile section in its config, without setting up Capacitor yourself.
---

A Protobase app runs as an iOS or Android app with nothing more than a `mobile` section in its `protobase.config.ts`. `protobase ios` and `protobase android` wrap the app in [Capacitor](https://capacitorjs.com): the app's shell, theme and favicon open from files on the device, and the app calls your server's API.

<gap>In the app, passkeys do not work yet.</gap> <gap>In the app, sign-in with another provider does not work yet.</gap> <gap>"Forgot password?" is not offered in the app, as the emailed link cannot lead back into it.</gap>

## 1. Install the tools

- **iOS**, on a Mac: Xcode, with a simulator.
- **Android**: the Android SDK, with an emulator, and JDK 21.

Set their variables, such as `ANDROID_HOME` and `JAVA_HOME`, in your shell, not in the project's `.env`: the commands hand npm and Capacitor no variable named in any of the project's `.env*` files, even when the shell sets a variable of the same name, since those files hold the app's secrets.

## 2. Add a mobile section

```ts
// protobase.config.ts
import { defineConfig } from '@protobase/config'

export default defineConfig({
  // ...
  mobile: {
    appId: 'com.example.shop',
    plugins: { '@capacitor/camera': '^8.0.0' },
  },
})
```

- `appId` is the app's id in reverse-DNS form, the same on iOS and Android: at least two parts separated by dots, each starting with a letter and holding only letters and digits. Underscores and hyphens are refused, as iOS rejects underscores and Android rejects hyphens; the `ios` and `android` commands stop early on such an id and suggests one without them.
- `plugins`, optional, are extra native [Capacitor plugins](https://capacitorjs.com/docs/plugins), npm name to version. Capacitor itself, `@capacitor/app`, `@capacitor/keyboard`, `@capacitor/splash-screen` and `@capawesome/capacitor-live-update` come with Protobase at fixed versions and cannot be listed. A plugin runs native code with the app's rights, so list only plugins the app needs. A plugin's JavaScript cannot call `CapacitorHttp`, `CapacitorCookies` or `WebView`, and `Capacitor.convertFileSrc` URLs do not load: call those from the plugin's native code.

The app is installed under the name it shows in its upper left, on iOS and Android alike: the `ios` and `android` commands read it from the server the app calls (its web manifest), so a `PROTOBASE_APP_NAME` the server runs with names the app on the phone too. When that server cannot be reached, `run`, `dev` and `open` warn and take the project's own name, the config's `name` or `PROTOBASE_APP_NAME` in its environment, and `build` stops.

On the home screen the app shows [its own icon](#the-icon), or Protobase's without one, on iOS and Android alike. While it starts, its [splash screen](#the-splash-screen) shows that icon in the middle of the app's background, unless you set one of its own: the `--background` [token](/reference/theme/) of its `protobase.theme.css`, or the default without one, light or dark as the phone is. The `ios` and `android` commands take it as a colour such as `#f4f3ee`, `rgb()`, `hsl()` or `white`, and stops on one a phone's splash screen cannot show, such as `oklch()` or `var()`.

With a mobile section, the API answers the app's origins, `capacitor://localhost` on iOS and `https://localhost` on Android, through [CORS](/reference/api/#cors). Apps without one get no new dependency, and `protobase build` and `protobase dev` work as before.

Signing in works in the app as on the web, with nothing more to set up:

- Emailed codes, passwords and the second step of two-factor authentication work. <gap>Passkeys do not work in the app yet.</gap> <gap>Sign-in with another provider does not work in the app yet.</gap>
- The app calls `/api/auth` through the device's native HTTP, naming its Capacitor origin. With a mobile section, sign-in trusts the Capacitor origin a request names, for that request only, without CORS. A POST from a Capacitor origin must send a JSON body: any other is refused with 415, as only a page in the app sends one.
- The session survives reloads, updates and relaunches. On Android it lives in the device's cookie store; on iOS in a keychain item that stays on the device, out of the WebView and the device's cookie store.
- <gap>"Forgot password?" is not offered in the app, as the emailed link cannot lead back into it.</gap>
- Page script cannot reach the session cookie, on iOS and Android alike: Capacitor's `CapacitorHttp`, `CapacitorCookies` and `WebView` plugins are refused to it, and so are the app's local file routes. A plugin that reads files for its JavaScript, such as `@capacitor/filesystem`, could still hand the cookie over.
- While you develop over plain `http://localhost` with a mobile section, a page served on `https://localhost` in the same browser can send sign-in requests that carry your dev session, as some browsers treat the two as the same site. Do not open untrusted pages on `https://localhost` while you develop.

### The icon

Name one square image in the mobile section, and every icon size for iOS and Android is made for you: the App Store icon with iOS's dark and tinted icons, and Android's launcher, round, adaptive and themed icons. Without one, the app shows the Protobase icon.

```ts
mobile: { appId: 'com.example.shop', icon: 'icon.png' },
```

- `icon` is a path from the project's folder to a square PNG of at least 1024 × 1024 pixels, or a square SVG. The `ios` and `android` commands stop on a missing file, any other format, an image that is not square or a smaller PNG, naming `mobile.icon`.
- The icon sits on the app's [`backgroundColor`](/reference/app-identity/#the-colours), or on the splash screen's light background without one: iOS's App Store icon is filled with it, as the App Store takes no transparency, and it is the background of Android's adaptive icon. With an icon, `backgroundColor` must be an opaque colour such as `#ffffff`, `rgb()` or `hsl()`.
- Android's adaptive icon draws the whole image within the middle 66 of its 108 dp, the safe zone no launcher's mask cuts into.
- An image on a transparent background also gives iOS's dark icon, its mark on the dark background iOS draws, and its tinted icon, the mark in greyscale, and Android's themed icon, in the mark's shape. An image without transparency gives none of these: iOS makes its dark and tinted icons from the App Store icon, and Android shows the icon as it is. A mark on a transparent background suits every platform best.
- The splash screen shows the app's icon too, on iOS with its corners rounded.

Changing the icon takes a new store release: a [live update](#7-live-updates) does not change it.

### The splash screen

Set a splash image and background colour in the mobile section, with dark-mode values if you like, and the app opens on that image in the middle of that colour, on iOS and Android alike. Without them it opens on its icon over its theme background.

```ts
mobile: {
  appId: 'com.example.shop',
  splash: { image: 'splash.png', background: '#0d9488', dark: { image: 'splash-dark.png', background: '#042f2e' } },
},
```

- `image` is a path from the project's folder to a square PNG of at least 1152 × 1152 pixels, or a square SVG. Android shows it at 288 dp and only its middle circle, two thirds of its side across, so keep everything you want seen within that circle; iOS shows the same circle. The `ios` and `android` commands stop on a missing file, any other format, an image that is not square or a smaller PNG, naming the setting.
- `background` is an opaque colour such as `#0d9488`, `rgb()` or `hsl()`; the `ios` and `android` commands stop on any other, naming the setting.
- `dark` holds the image and background for dark mode. One left out there takes the light one, so a single image and colour serve both. A dark image needs a light one.
- Each is optional: an image without a background sits on the theme background, and a background without an image shows the icon on it.

The splash image is a centred image, not full-screen artwork, as that is all Android's splash screen shows. Changing it takes a new store release: a [live update](#7-live-updates) does not change it.

## 3. Run it

```sh
protobase android run
protobase ios run
```

The first run installs Capacitor into `.protobase/mobile/`, which ignores itself in git. Every run builds the app's files as [`protobase build`](/reference/cli/#build) does and generates the native project from your config again, so never edit the projects in `.protobase/mobile/` by hand. Your own package.json gains nothing.

In the app, the admin keeps clear of the status bar, the notch, the home indicator and Android's system bars, and it does not zoom: a focused input leaves the page at its scale, and so does a pinch. <gap>The status bar's text cannot follow the theme chosen in the app, only the phone's light or dark mode, because setting the status bar's style is not implemented.</gap>

The app calls the server at the app's `url` (`PROTOBASE_URL` by default); pass `--api https://shop.example.com` for another one. Plain http is only for a server on this machine (`localhost`) or, on the Android emulator, its host `10.0.2.2`; any other server needs https. An Android phone on USB reaches a server on `localhost` through a forwarded port; an iPhone needs an https server.

`--target <id>` picks the simulator, emulator or device; without it Capacitor asks.

To run on your iPhone, connect it, turn on its Developer Mode and pass your Apple team id, from a paid Apple Developer membership or the free personal team of the Apple ID you added in Xcode's settings:

```sh
protobase ios run --team ABCDE12345
```

Every run signs the app for development with that team, letting Xcode create the profile and register the phone, and installs it on the connected iPhone, or on `--target` when several are connected. The first time, trust your developer certificate on the phone in Settings, General, VPN & Device Management. A free team signs only an `appId` no one else has taken.

### Files from the phone

<gap>In the iOS app, Import cannot read a workbook of 150,000 rows or more because reading one without crashing the app's page is not implemented.</gap>

In the iOS and Android app, [Import](/guides/import-records/) and file fields open the phone's file picker, offering Excel, CSV and JSON files from the device and its cloud drives, with nothing to set up. On Android, a CSV that a drive labels as another type, or as a file of no known type, can be picked too; Import reads a file by its name. On the iOS Simulator a workbook of 100,000 rows reads in about 8 seconds.

### The camera

Say what the app uses the camera for, and its pages may ask for it, such as to [scan a code](/reference/ui-config/#scanning-a-code) into a form:

```ts
mobile: {
  appId: 'com.example.shop',
  camera: 'Scans the codes on your parts',
},
```

iOS shows that sentence when the app first asks for the camera; Android asks in its own words. Without it the camera stays closed to the app's pages, and a scan says it is blocked. Adding it takes a new store release.

## 4. Live reload

```sh
protobase android dev
protobase ios dev
```

starts `protobase dev` and runs the app against it in one command: the app opens the dev server instead of its own files, so it reloads as you save. It takes `protobase dev`'s options, such as `--port`, and `run`'s `--target`. The app opens the dev server over plain http on `localhost`, which the iOS Simulator, the Android emulator and an Android phone on USB reach, but not an iPhone: on an iPhone, run the app with `protobase ios run --team` against an https server. `protobase dev --android` and `protobase dev --ios` are the same command. Ctrl+C stops the app's run first, which takes the dev server's address back out of the native project, then the dev server.

## 5. Open the native project

```sh
protobase ios open
```

opens the generated project in Xcode, or with `protobase android open` in Android Studio. To run it from Xcode on an iPhone, pick a signing team in Signing & Capabilities, or use `protobase ios run --team`.

## 6. Build a release

```sh
protobase android build --app-version 1.2.3 --build-number 7 --api https://shop.example.com
protobase ios build --app-version 1.2.3 --build-number 7 --api https://shop.example.com --team ABCDE12345
```

makes a signed release binary: an `.aab` to upload to Google Play, an `.ipa` to upload to App Store Connect. It goes to `mobile-release/`, which ignores itself in git, named `<appId>-<version>-<build number>`; `--out <dir>` picks another folder.

- The binary carries the app's files, so it opens without a network and never downloads anything on its first launch; offline it says it cannot reach the server, as the web app does.
- A release calls its server over https, at `--api` or the app's `url`: plain http, `localhost` and `10.0.2.2` are refused.
- `--app-version` is the version the stores show, one to three numbers such as `1.2.3`. `--build-number` is a whole number that must rise with every upload, such as your CI's run number.
- Extra plugins run at build time with access to your signing key, so add only plugins you trust.
- iOS and Android apps built by `run`, `dev` and `build` carry nothing over to a new phone or from a backup, so no working session sits in a backup or on another phone. Android apps opt out of backup and device-to-device transfer; an iOS app keeps its session in a keychain item that never leaves the device, and its first launch after a restore, even on the same iPhone, or a move to a new one, removes everything the app kept before its page loads. On a new phone, or after restoring a backup, the app starts as a fresh install: your users sign in again, and unsent drafts and downloaded live updates are gone. Reinstalling an iOS app starts it as a fresh install too.

**Android.** Make an upload key once, outside the project, and never commit it:

```sh
keytool -genkeypair -v -keystore ~/.android-keys/upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

Use it as the upload key with Play App Signing. Set these variables in your shell or as CI secrets, never as command arguments, where other users of the machine can read them:

- `PROTOBASE_ANDROID_KEYSTORE`: the keystore file, absolute or relative to the project folder.
- `PROTOBASE_ANDROID_KEYSTORE_PASSWORD` and `PROTOBASE_ANDROID_KEY_PASSWORD`: its passwords.
- `PROTOBASE_ANDROID_KEY_ALIAS`: the key's alias, `upload` above.

Only Gradle gets them, for the length of the build: npm, its install scripts and Capacitor never do. The build needs the Android SDK and JDK 21.

**iOS**, on a Mac with Xcode: `--team` is your Apple Developer team id, shown in your account's membership details. Xcode signs with the certificates and profiles of the account you added in its settings. For manual signing, pass `--certificate <name>` and `--profile <name>` too. <gap>Manual signing cannot use a certificate or profile name that holds `<`, `>` or `&` because writing the escaped export options is not implemented.</gap> Xcode creates the certificates and profiles a new app lacks.

To sign without an account in Xcode, as on a build machine, make an App Store Connect API key with the Admin role and set `PROTOBASE_IOS_API_KEY_PATH` to its `.p8` file, absolute or relative to the project folder, `PROTOBASE_IOS_API_KEY_ID` to its key id and `PROTOBASE_IOS_API_KEY_ISSUER` to its issuer id. Set all three or none; manual signing ignores them. The bundle id must exist on the team first.

## 7. Live updates

The app updates its files itself from your app's origin, on Android and iOS alike, so it gets UI changes without a store release. Make a key pair once:

```sh
protobase mobile keys
```

Set `PROTOBASE_MOBILE_SIGNING_KEY` from its first line where `protobase build` runs, such as your CI, as a secret, and put the public key in the mobile section, which is safe to commit:

```ts
mobile: {
  appId: 'com.example.shop',
  publicKey: `-----BEGIN PUBLIC KEY-----
...
-----END PUBLIC KEY-----`,
},
```

Build the binary again. With the key, `protobase build` writes `public/release.json` and `public/release.json.sig` beside the app's files. [Serve the signed release](#serve-and-verify-a-mobile-release) with each deploy so it reaches the app: it downloads the release in the background and runs it at its next start, or when it comes back to the foreground after 5 minutes or more away, on the page it showed and still signed in, behind its splash screen. Right after someone signs in, it switches before the app opens. It never switches while in use, within 5 minutes of leaving it, or over unsaved changes on the page, and it asks nobody to reload. A release that fails to start goes back to the files the binary carries. Releases run on binaries of the same native code; a Protobase release that changes the native code, or a new native plugin, needs a store release. See [the live updater](/reference/cli/#the-live-updater).

### In a host app's own views

A native host app that embeds the shell and serves its files in its own views, rather than through the Capacitor web view, takes the same releases through the same checks with `HostedReleases` from `@protobase/mobile`'s iOS package. A release's `index.html` names no API origin, so the host serves it with `<meta name="protobase-api-origin" content="<API origin>">` added right after its `<head>` start tag, before anything the page holds. The host decides when a new release takes over:

```swift
let releases = try HostedReleases.make(
  HostedReleaseSettings(releaseBase: "https://shop.example.com", publicKey: publicKey, fingerprint: fingerprint, builtInOrder: builtInOrder),
  builtInFiles: Bundle.main.url(forResource: "shell", withExtension: nil)!
).get()

serve(releases.currentFiles)          // the release swapped in earlier, or the binary's own files
releases.check { outcome in           // downloads and checks a new release in the background
  if case .ready = outcome { /* swap it in when nothing is open */ }
}
if releases.swap() { serve(releases.currentFiles) }
```

Each set of files a host serves takes its own `name`, so their releases stay apart. A swapped-in release that no longer passes its checks, or that an update of the app made older than the files it carries, gives way to the binary's own files at the next start.

#### Protobase's own shell

Every Protobase release attaches its shell, signed as a release for host apps, to its [release page](https://github.com/PrototeamHQ/protobase/releases):

- `protobase-shell-release.tar.gz`: the shell of `@protobase/ui` at that version, its files as the package registry serves them, with their `release.json` and `release.json.sig`. The release is bound to the app id `net.protobase.shell`, whichever host app takes it, to the fingerprint of the native packages its `protobase.shell.json` names, and to the time of the release's tagged commit, in ms, as its order.
- `protobase-shell-release.pem`: the public key that verifies it, the same for every release.

Protobase serves the newest shell at `https://shell.protobase.net`. A host app can use that release base directly or serve the unpacked archive from its own static host. Each file, including `index.html`, must answer with a 200 at its own path because the updater follows no redirects. [Configure the signature header](#serve-and-verify-a-mobile-release) when you serve the archive yourself. The binary carries the files of the archive it is built with, pins the public key, and takes the fingerprint and order that archive's `release.json` names.

```swift
let releases = try HostedReleases.make(
  HostedReleaseSettings(releaseBase: "https://shell.protobase.net", publicKey: shellPublicKey, fingerprint: shellFingerprint, builtInOrder: shellOrder),
  builtInFiles: Bundle.main.url(forResource: "shell", withExtension: nil)!,
  appId: "net.protobase.shell"
).get()
```

A Protobase release that changes the native packages the shell runs on changes its fingerprint: binaries built before it keep their last release until a store release built with the new shell.

### Serve and verify a mobile release

Every signed release on iOS and Android has an indented UTF-8 `release.json` with this shape:

```json
{
  "manifest": [
    {
      "href": "index.html",
      "checksum": "2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881",
      "sizeInBytes": 1
    }
  ],
  "order": 1800000000000,
  "appId": "net.protobase.shell",
  "fingerprint": "0123456789abcdef"
}
```

The host sends the contents of `release.json.sig` as the `Protobase-Release-Signature` response header on `release.json`. The value is lowercase hex with two digits per signature byte. The updater verifies RSA PKCS#1 v1.5 with SHA-256 over `protobase-mobile-release`, one LF, and the exact response body bytes before parsing the JSON.

`protobase serve` sends the header automatically. On a static host or proxy, generate the header for the `/release.json` route from the sibling signature file during deployment. Publish the header and JSON together, send `Cache-Control: no-cache` on the JSON, and preserve its bytes through the proxy. The updater reads the signature from the same HTTP response as the JSON. For a static host with `_headers` support, print the release rule from the deployed assets directory. Merge it into the existing `_headers` file, or create that file if needed. If `/release.json` already has a rule, replace the signature value and preserve its other header settings.

```sh
printf '/release.json\n  Protobase-Release-Signature: %s\n  Cache-Control: no-cache\n' \
  "$(cat release.json.sig)"
```

To verify a deployed release, save the app's pinned public key as `public-key.pem` (or use `protobase-shell-release.pem` for the shell). Run this in a fresh directory with that key:

```sh
base=https://shell.protobase.net
status=$(curl --silent --show-error --max-time 60 --dump-header release.headers \
  --output release.json --write-out '%{http_code}' "$base/release.json")
if [ "$status" = 200 ]; then
  awk 'tolower($1) == "protobase-release-signature:" { sub(/\r$/, ""); print $2 }' \
    release.headers | xxd -r -p > release.signature
  { printf 'protobase-mobile-release\n'; cat release.json; } > release.signed
  openssl dgst -sha256 -verify public-key.pem -signature release.signature release.signed
else
  printf 'Expected HTTP 200, got %s\n' "$status" >&2
fi
```

A matching response prints `Verified OK`. Use the downloaded bytes directly, including whitespace and the final newline.

## 8. What the stores accept

You submit the app under your own developer account, on both stores: Apple rejects apps from a template or app generation service unless the provider of the app's content submits them ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) 4.2.6).

- **What may change without a store release:** the app's files, which a later Protobase release can update over the air: the shell, theme, in-app logo and copy, and fixes and features within the app's purpose. Apple allows downloaded interpreted code that does not change the app's primary purpose ([Apple Developer Program License Agreement](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/) 3.3.1(B)), and Google Play allows JavaScript in a WebView ([Device and Network Abuse](https://support.google.com/googleplay/android-developer/answer/9888379)).
- **What needs a store release:** native code, Capacitor or plugin changes (`mobile.plugins`), turning [push](#9-push-notifications) on or off, permissions, the app's name, its home-screen icon and its splash screen.
- **Big new features** still go through Apple's review with a store release, even when they could ship over the air: Apple asks that an app's features be documented and reviewed, none hidden (App Review Guidelines 2.3.1 and 2.5.19).
- **Account deletion is built in:** Apple requires an app that lets people create an account to let them delete it in the app too (App Review Guidelines 5.1.1(v)). The account page's [Delete account](/reference/auth/#deleting-the-account) does that, on by default; keep `auth.accountDeletion` on for an app you submit.
- **A plain WebView of an admin app risks rejection:** Apple expects an app to be more than a repackaged website (4.2). Native touches help, such as push notifications, sharing, the camera or biometric sign-in, through `mobile.plugins`.

## 9. Push notifications

With [`notifications()`](/reference/notifications/) on, the `ios` and `android` commands set push up in the app itself: there is no push setting in the mobile section.

The user turns push on from the [bell](/reference/notifications/#in-the-browser). The phone asks for the permission then. Signing out removes the phone's registration.

A tap on a notification whose `url` is on your app's server opens that page inside the app. Any other `http` or `https` url opens in the phone's browser, never inside the app, and any other url opens nothing. Turning push on or off changes the app's native code, so it ships in a store release, not a [live update](#7-live-updates). <gap>An app with `notifications()` on cannot get live updates on Protobase Cloud because fingerprinting its release with the manifest's `push` is not implemented there.</gap> <gap>A self-hosted server cannot offer live updates to an app whose config function turns `notifications()` on for `build` and not for `serve`, or the other way round, because fingerprinting a served release from its bundle's manifest is not implemented.</gap>

### Android

Put your Firebase project's `google-services.json` in the project folder, next to `protobase.config.ts`. You download it from the Firebase console (Project settings, Your apps, an Android app whose package name is the mobile section's `appId`). Every `protobase android` run and build copies it into the Android app. Without it, the Android app builds without push and every run says so, naming the path. The server sends through FCM once you set [`PROTOBASE_FCM_SERVICE_ACCOUNT`](/reference/notifications/#android). Android asks for the permission from Android 13 on.

### iOS

`protobase ios` adds the push capability to the iOS app and forwards its APNs token to Capacitor itself, on every run and build. Automatic signing turns push on for the app id in your Apple developer account; with manual signing (`--certificate` and `--profile`), the provisioning profile must include push notifications. A free team cannot sign an app with push, so running one on a phone needs a paid team; the simulator needs none.

The server sends through APNs once you create an APNs key in your Apple developer account (Certificates, Identifiers & Profiles, Keys) and set three variables on the server: the `.p8` file's text in `PROTOBASE_APNS_KEY`, with its line breaks or pasted on one line, the key's id in `PROTOBASE_APNS_KEY_ID` and your team's id in `PROTOBASE_APNS_TEAM_ID`. See [iOS in the notifications reference](/reference/notifications/#ios).

Development runs (`protobase ios run`, `dev` and `open`) register with the APNs sandbox, and store builds (`protobase ios build`) with production, so a phone gets push only from a server sending to the environment its build registered in.
