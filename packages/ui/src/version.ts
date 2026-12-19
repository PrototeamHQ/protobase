import packageJson from '../package.json' with { type: 'json' }

/** The Protobase version this @protobase/ui is, the shell's, which the start cache keeps what it holds for. */
export const protobaseVersion: string = packageJson.version
