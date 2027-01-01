// Vite resolves external imports to absolute paths before handing them to the
// runtime. A second choice here gives the project's config its own classes and
// registries. Follow the entry the runtime actually chose, including conditions
// passed through the environment rather than the command line.
export const runtimeConditions = (defaults: readonly string[]) => {
  const conditions = [...defaults]
  if (process.versions.bun) conditions.push('bun')
  if (import.meta.resolve('@protobase/server').endsWith('/dist/index.js')) conditions.push('protobase-unbundled')
  return conditions
}
