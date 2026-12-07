// The app's texts in namespaces, as i18next splits them: one file per language and namespace,
// `locales/<lng>/<ns>.json`, and keys written `<ns>:<key>`. The default namespace's keys stay bare, so the texts of
// `translations({ en, nl })` and of `locales/<lng>/translation.json` are read by the same keys.

/** The namespace a key without one reads, `locales/<lng>/translation.json`: i18next's default. */
export const defaultNamespace = 'translation'

/** The separator between a key's namespace and the key itself: `invoices:send.title`. */
export const namespaceSeparator = ':'

/**
 * The key a text is stored under: `<ns>:<key>` for a namespace's text, the bare key for the default namespace's. A key
 * that names its own namespace keeps it, as in i18next; `ns` is the namespace of a key that names none.
 */
export const namespacedKey = (ns: string | undefined, key: string) => {
  const qualified = ns === undefined || key.includes(namespaceSeparator) ? key : `${ns}${namespaceSeparator}${key}`
  const ownPrefix = `${defaultNamespace}${namespaceSeparator}`
  return qualified.startsWith(ownPrefix) ? qualified.slice(ownPrefix.length) : qualified
}

/** Whether a stored key is one of the namespace's. */
export const inNamespace = (ns: string, key: string) => {
  const separator = key.indexOf(namespaceSeparator)
  return ns === defaultNamespace ? separator === -1 : separator !== -1 && key.slice(0, separator) === ns
}
