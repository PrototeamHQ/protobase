type Manifest = { imports?: Record<string, string>; dependencies?: Record<string, string> }

// `react` for `react/jsx-runtime`, `@protobase/server` for `@protobase/server/email`.
const packageOf = (target: string) => target.split('/').slice(0, target.startsWith('@') ? 2 : 1).join('/')

/**
 * The aliases of a package.json's `imports` that name a package its `dependencies` do not list. dependency-cruiser looks
 * an alias up by its own name (`#react-email`), so it cannot tell whether the package behind one is listed.
 */
export const undeclaredAliases = ({ imports = {}, dependencies = {} }: Manifest) =>
  Object.entries(imports).filter(([, target]) => !target.startsWith('./') && !Object.hasOwn(dependencies, packageOf(target))).map(([alias, target]) => `${alias} → ${target}`)
