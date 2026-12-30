import preset from '../tsconfig.json' with { type: 'json' }

// The modules the package types are the `paths` of the tsconfig.json an app's own extends: each import's file in dist/.
const paths: Record<string, string[]> = preset.compilerOptions.paths

/** Each import an app can write or a declaration here makes, with its file from the package's folder. */
export const modules = Object.entries(paths).map(([id, [file]]) => ({ id, file: file! }))

const copiedFolder = './dist/copied/'

/** The modules bundled into one file each, sharing what they have in common. */
export const bundled = modules.filter(({ file }) => !file.startsWith(copiedFolder))

/** The packages whose declarations are copied as they are. */
export const copiedPackages = [...new Set(modules.filter(({ file }) => file.startsWith(copiedFolder)).map(({ file }) => file.slice(copiedFolder.length).split('/')[0]!))]
