// The PostgreSQL that `protobase dev` and protobase-try run without a database of the user's: the binaries of the npm
// packages @embedded-postgres/<platform>, one per machine, at one pinned version, each with the integrity the npm
// registry lists for its tarball.

export const postgresVersion = '18.6.0-beta.19'

const integrities: Record<string, string> = {
  'linux-x64': 'sha512-U7sqNsI2M5OPAClnptT05bGSnos4IESgUesNytwvgXQ9L4GKY1mnJciXab6CE1pWm3Kes4/UrsZVJJZKBMFZbw==',
  'linux-arm64': 'sha512-mDNZiZkT+Wyxh+BD8HH1n603ircuVLSbQT2bVQeC0D7vk7zPO+54RNRUuC7H0RyTlU6l4FxOxjE6D1Yun1JgMg==',
  'darwin-x64': 'sha512-ipQDDcoc72moknp3QHP3sgj90/ZG6IqBhN9mdd1eOfBEwJUJXESfuoyNiTwUc4PoNDmnx51nRqQwzxoKMUwSTw==',
  'darwin-arm64': 'sha512-FHuiAR1sQUw8J6M+UVFlzd1D8oP4rlL+16Zgd1STqCCzWmO6dFjXBCEQ2I1JaGVQKOE85NlCjNNKuy8RiIrsqw==',
  'windows-x64': 'sha512-fp8d8f+6WfJQftX0D+l1vUTLPwCN5hlhV/g/KI5zDBwHURmta6ph3/kJeEOVirtbczO/pKQlqM4cELB2c7Sp7Q==',
}

// Node's platform names by the packages' names. There is no Windows arm64 package: Windows on arm64 runs the x64
// binaries through its built-in emulation.
const systems: Record<string, string> = { linux: 'linux', darwin: 'darwin', win32: 'windows' }
const emulated: Record<string, string> = { 'windows-arm64': 'windows-x64' }

export type PostgresPackage = { name: string; tarball: string; integrity: string }

/** The package for `platform` and `arch`, such as @embedded-postgres/linux-x64; fails on a machine none is built for. */
export const postgresPackage = (platform: string, arch: string): PostgresPackage => {
  const native = `${systems[platform] ?? platform}-${arch}`
  const machine = emulated[native] ?? native
  const integrity = integrities[machine]
  if (!integrity) throw new Error(`there is no PostgreSQL build for ${platform}-${arch}: set DATABASE_URL to a Postgres database of yours`)
  return { name: `@embedded-postgres/${machine}`, tarball: `https://registry.npmjs.org/@embedded-postgres/${machine}/-/${machine}-${postgresVersion}.tgz`, integrity }
}
