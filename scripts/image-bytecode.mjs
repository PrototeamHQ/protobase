// Run inside the development image, with its Bun and CPU. The standalone
// bytecode format uses require. Resolve static imports as ESM at build time
// so an import-only package or one with a different require entry still
// supplies the same module. Leave dynamic imports and package conditions
// between Protobase libraries to the runtime.
import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const externalImports = {
  name: 'external-imports',
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, ({ path: id, importer, kind }) => {
      if (kind !== 'import-statement' || id.startsWith('node:') || id.startsWith('@protobase/')) return { path: id, external: true }
      const from = path.dirname(importer)
      return { path: path.relative(from, Bun.resolveSync(id, from)), external: true }
    })
  },
}

const compile = async (dir) => {
  const file = path.join(dir, 'package.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  if (!manifest.exports?.['.']?.['protobase-unbundled']) return
  const root = path.join(dir, 'dist/bundle')
  const entrypoints = readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => path.join(root, f))
  // Each chunk gets its own JS and .jsc sidecar. Inlining siblings here
  // would give every entry a private copy of the shared chunks.
  await Bun.build({
    entrypoints, root, outdir: path.join(dir, 'dist/bytecode'),
    target: 'bun', format: 'cjs', bytecode: true,
    external: ['./*', '../*'], plugins: [externalImports],
  })
  for (const [id, target] of Object.entries(manifest.exports)) {
    if (!target['protobase-unbundled']) continue
    const { default: bundle, ...conditions } = target
    manifest.exports[id] = { ...conditions, bun: bundle.replace('/bundle/', '/bytecode/'), default: bundle }
  }
  // Bun hardlinks the installs to the download cache. Change only this install.
  writeFileSync(file + '.new', JSON.stringify(manifest))
  renameSync(file + '.new', file)
}

for (const root of process.argv.slice(2)) {
  for (const name of readdirSync(root)) await compile(path.join(root, name))
}
