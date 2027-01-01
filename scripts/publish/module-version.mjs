// The version of the modules a package of app modules publishes: the CLI refuses an installed module whose constructor
// names another version than its package, and an ejected copy keeps the version it was copied at, so each module.ts
// holds it as a literal.

/** `manifest` at `version`, with the metadata of its modules. */
export const stampManifest = ({ protobaseModule, ...manifest }, version) => ({
  ...manifest,
  version,
  ...(protobaseModule && { protobaseModule: protobaseModule.map((module) => ({ ...module, version })) }),
})

/** The source of a module.ts, which names `from` once as its version, at `version`. */
export const stampModule = (source, from, version) => {
  const parts = source.split(`version: '${from}'`)
  if (parts.length !== 2) throw new Error(`expected version: '${from}' once in the module's source, found it ${parts.length - 1} times`)
  return parts.join(`version: '${version}'`)
}
