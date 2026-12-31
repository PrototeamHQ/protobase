// The ready-made modules an app can add, as the packages that hold them publish them in package.json, which is also what
// `protobase module options` and hosts' module lists read. Each module describes itself, so the modules page never drifts.
import official from '../../../../packages/modules/package.json'

interface PublishedModule {
  package: string
  id: string
  export: string
  description?: string
}

const published: PublishedModule[] = official.protobaseModule

export const modules = published.map(({ package: pkg, id, export: constructor, description }) => {
  if (!description) throw new Error(`${pkg}/${id} has no description for the modules page: add one to its module.ts and package.json`)
  return { constructor: `${constructor}()`, package: pkg, description }
})

export const modulesMarkdown = () => modules.map((module) => `- \`${module.constructor}\` from \`${module.package}\`: ${module.description}`).join('\n')
