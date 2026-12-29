// Bundle all entry points together so a class, symbol or registry used by two of them
// lives in one shared chunk. Dependencies stay external, including other workspace packages.
export const libraryBuild = (entry: string[]) => [
  { entry, fixedExtension: false, unbundle: true, dts: true },
  { entry, fixedExtension: false, outDir: 'dist/bundle', dts: false, sourcemap: 'hidden' as const },
]
