// Bundle all entry points together so a class, symbol or registry used by two of them
// lives in one shared chunk. Dependencies stay external, including other workspace packages.
export const libraryBuild = (entry: string[]) => [
  { entry, fixedExtension: false, unbundle: true, dts: true },
  {
    entry, fixedExtension: false, dts: false, sourcemap: 'hidden' as const,
    // Keep both trees under the caller's output directory, even when it overrides dist.
    outputOptions: { entryFileNames: 'bundle/[name].js', chunkFileNames: 'bundle/[name]-[hash].js' },
  },
]
