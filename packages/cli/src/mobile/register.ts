import type { Command } from 'commander'

const out = (text: string) => process.stdout.write(text)

export const registerMobile = (program: Command) => {
  const mobile = program.command('mobile').description('Keys for the iOS and Android apps of the project in the current directory')

  mobile
    .command('keys')
    .description('Print a fresh key pair for live updates: PROTOBASE_MOBILE_SIGNING_KEY for protobase build, and the public key for mobile.publicKey')
    .action(async () => (await import('./print-signing-keys')).printSigningKeys(out, (text) => void process.stderr.write(text)))
}
