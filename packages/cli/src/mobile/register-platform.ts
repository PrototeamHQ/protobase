import path from 'node:path'
import type { Command } from 'commander'
import { devServerOptions, runDevCommand } from '../dev/command'
import { parseAppVersion, parseBuildNumber, parseSigningName, parseTeamId } from './arguments'
import { type Platform, platformLabels, platforms } from './platform'

const out = (text: string) => process.stdout.write(text)

const collect = (value: string, previous: string[]) => [...previous, value]

const apiHelp = "the server the app calls (default: the app's URL, url or PROTOBASE_URL)"
const extendHelp = "merge the protobase.config.ts and protobase.ui.tsx in this folder before the project's, repeatable"
const targetHelp = 'the device or simulator to run on (default: Capacitor asks)'
const teamHelp = 'your Apple Developer team id, which signs the app to run on your iPhone'

// Adds `--team` to a command of the iOS group only, so Android's help never lists it.
const withTeam = (command: Command, platform: Platform) => (platform === 'ios' ? command.option('--team <id>', teamHelp, parseTeamId) : command)

const registerDev = (group: Command, platform: Platform) => {
  const dev = devServerOptions(group.command('dev').description(`Serve the admin app and API as protobase dev does, and run the ${platformLabels[platform]} app live against it, reloading as you save; Ctrl+C stops both`))
  // No --team: an iPhone cannot open the dev server, which serves plain http on this machine only.
  dev.option('--target <id>', platform === 'ios' ? 'the simulator to run on (default: Capacitor asks)' : targetHelp).action((opts) => runDevCommand(opts, { platform, ...(opts.target && { target: opts.target }) }))
}

const registerRun = (group: Command, platform: Platform) => {
  const run = group.command('run').description('Generate the native project and run the app in a simulator, an emulator or on a device').option('--api <url>', apiHelp).option('--target <id>', targetHelp)
  withTeam(run, platform)
    .option('--extend <dir>', extendHelp, collect, [])
    .action(async (opts) => {
      const [{ mobileRun }, { resolveExtensions }] = await Promise.all([import('./run'), import('../project/extensions')])
      await mobileRun(
        { projectDir: process.cwd(), platform, extensions: resolveExtensions(opts.extend), ...(opts.api !== undefined && { api: opts.api }), ...(opts.target && { target: opts.target }), ...(opts.team && { team: opts.team }) },
        out,
      )
    })
}

const registerOpen = (group: Command, platform: Platform) => {
  group
    .command('open')
    .description(`Generate the native project and open it in ${platform === 'ios' ? 'Xcode' : 'Android Studio'}`)
    .option('--api <url>', apiHelp)
    .option('--extend <dir>', extendHelp, collect, [])
    .action(async (opts) => {
      const [{ mobileOpen }, { resolveExtensions }] = await Promise.all([import('./run'), import('../project/extensions')])
      await mobileOpen({ projectDir: process.cwd(), platform, extensions: resolveExtensions(opts.extend), ...(opts.api !== undefined && { api: opts.api }) }, out)
    })
}

const registerBuild = (group: Command, platform: Platform) => {
  const build = group
    .command('build')
    .description(`Generate the native project and build a signed release: ${platform === 'ios' ? 'an .ipa for the App Store' : 'an .aab for Google Play'}`)
    .requiredOption('--app-version <version>', 'the version the stores show, such as 1.2.3', parseAppVersion)
    .requiredOption('--build-number <number>', 'the build number, higher with each upload', parseBuildNumber)
    .option('--api <url>', `${apiHelp}; https only`)
    .option('--out <dir>', 'the folder the binary goes to', 'mobile-release')
  if (platform === 'ios') {
    build
      .option('--team <id>', 'your Apple Developer team id', parseTeamId)
      .option('--certificate <name>', 'manual signing: the signing certificate', parseSigningName)
      .option('--profile <name>', 'manual signing: the provisioning profile', parseSigningName)
  }
  build.option('--extend <dir>', extendHelp, collect, []).action(async (opts) => {
    if (Boolean(opts.certificate) !== Boolean(opts.profile)) throw new Error('Manual signing takes both --certificate and --profile')
    const [{ mobileBuild }, { resolveExtensions }] = await Promise.all([import('./build'), import('../project/extensions')])
    const projectDir = process.cwd()
    await mobileBuild(
      {
        projectDir,
        platform,
        extensions: resolveExtensions(opts.extend),
        ...(opts.api !== undefined && { api: opts.api }),
        version: { version: opts.appVersion, build: opts.buildNumber },
        outDir: path.resolve(projectDir, opts.out),
        ...(opts.team && { ios: { team: opts.team, ...(opts.certificate && { manual: { certificate: opts.certificate, profile: opts.profile } }) } }),
      },
      out,
    )
  })
}

/** `protobase ios` and `protobase android`: each platform's dev, run, open and build, from the mobile section of protobase.config.ts. */
export const registerPlatforms = (program: Command) => {
  for (const platform of platforms) {
    const group = program.command(platform).description(`Run and build the project in the current directory as an ${platformLabels[platform]} app, from the mobile section of its protobase.config.ts`)
    registerDev(group, platform)
    registerRun(group, platform)
    registerOpen(group, platform)
    registerBuild(group, platform)
  }
}
