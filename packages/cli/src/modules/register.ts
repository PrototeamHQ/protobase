import type { Command } from 'commander'
import type { runModuleCommand } from './commands'

export const registerModules = (program: Command) => {
  const module = program.command('module').description('List, configure and copy the app’s modules')
  const register = (name: Parameters<typeof runModuleCommand>[0], description: string, argument?: '<module>' | '<modules...>') => {
    const command = module.command(name).description(description).option('--json', 'report results and errors as JSON')
    if (argument) command.argument(argument, 'package/module-id or module folder')
    command.action(async (...args) => {
      const current = args.at(-1) as Command
      const { runModuleCommand } = await import('./commands')
      const targets = argument === '<modules...>' ? args[0] : argument ? [args[0]] : []
      await runModuleCommand(name, targets, current.optsWithGlobals())
    })
    return command
  }
  register('list', 'List enabled modules and installed modules that are disabled')
  register('options', 'Show a module’s option schema and requirements, including from the registry', '<module>')
  register('manifest', 'Print the package metadata of a module source folder', '<module>').option('--export <name>', 'constructor export to read')
  register('add', 'Select modules from installed packages or local folders', '<modules...>').option('--options <json>', 'constructor options when adding one module')
  register('configure', 'Replace a selected module’s constructor options', '<module>').requiredOption('--options <json>', 'complete constructor options')
  register('eject', 'Copy a module into the app and switch to that source', '<module>')
  register('remove', 'Disable a module, keeping its package and all database data', '<module>')
}
