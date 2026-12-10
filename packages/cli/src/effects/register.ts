import type { Command } from 'commander'

const out = (text: string) => void process.stdout.write(text)

export const registerEffects = (program: Command) => {
  const effects = program.command('effects').description('Bring the outside objects the effects keep in step with the records')

  effects
    .command('rerun')
    .description("Run an effect again on every record that owns its outside objects, such as after config they do not hold changed, or an object was changed by hand")
    .argument('<effect>', 'the effect, by its name')
    .action(async (name: string) => {
      const [{ rerunEffect }, { loadBundleProject }] = await Promise.all([import('@protobase/server/internal'), import('../project/load-bundle-project')])
      const project = await loadBundleProject(undefined, process.cwd())
      const queued = await rerunEffect(project.db, project.resources.map((source) => source.toModel()), name).finally(() => project.close())
      out(`Queued ${queued} record${queued === 1 ? '' : 's'} for ${name}; the app's workers run it\n`)
    })
}
