// The config module by convention: config/index.ts, plus every config/<dir>/ui.ts export the index does not
// already export, named `<dir>:<export>`, and the texts of locales/<lng>/<ns>.json as `locales/`, which the server
// reads as the app's texts. Imports nothing, so `protobase build` can inline it into a bundle.
// `order` names the index's exports in the order its source declares them, which a bundle's namespace has lost.
export const conventionConfig = (index: Record<string, unknown>, uiModules: Array<[dir: string, exports: Record<string, unknown>]>, order: string[] = [], locales: Array<[language: string, namespace: string, json: Record<string, unknown>]> = []) => {
  const config: Record<string, unknown> = Object.fromEntries(order.filter((name) => Object.hasOwn(index, name)).map((name) => [name, index[name]]))
  Object.assign(config, index)
  for (const [dir, exports] of uiModules) {
    for (const [key, value] of Object.entries(exports)) {
      if (!Object.values(config).includes(value)) config[`${dir}:${key}`] = value
    }
  }
  if (locales.length > 0) {
    const languages: Record<string, Record<string, unknown>> = {}
    // A JSON file imported as a module is its default export
    for (const [language, namespace, json] of locales) (languages[language] ??= {})[namespace] = json.default ?? json
    config['locales/'] = { kind: 'locales', languages }
  }
  return config
}
