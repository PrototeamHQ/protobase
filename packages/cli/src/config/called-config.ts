import type { AppModule, ConfigEnv, ProtobaseConfig } from '@protobase/config'
import { AppError } from '@protobase/server'
import { moduleLabel } from '../modules/manifest'
import { runtimeOptions, type ConfigIssue } from './runtime-options'

type FileIssue = ConfigIssue & { file: string }

class ConfigOptionsError extends AppError {
  constructor(readonly issues: FileIssue[]) {
    super(`Invalid config settings:\n${issues.map(({ file, path, message }) => `  ${file}${path ? ` · ${path}` : ''}: ${message}`).join('\n')}`)
  }
}

/** Read each config in merge order and report invalid settings from all of them together. */
export const collectConfigs = async <Input, Result>(inputs: Input[], read: (input: Input) => Promise<Result>) => {
  const results: Result[] = []
  const issues: FileIssue[] = []
  for (const input of inputs) {
    try {
      results.push(await read(input))
    } catch (error) {
      if (!(error instanceof ConfigOptionsError)) throw error
      issues.push(...error.issues)
    }
  }
  if (issues.length) throw new ConfigOptionsError(issues)
  return results
}

/** The config `input` describes for `configEnv`: itself, or what its function returns, with its `$env` values read. */
export const calledConfig = async (input: unknown, configEnv: ConfigEnv, label: string): Promise<ProtobaseConfig> => {
  const config = typeof input === 'function' ? await input(configEnv) : input
  const { value, issues } = runtimeOptions(config, configEnv.env)
  const problems = issues.map((issue) => ({ ...issue, file: label }))
  const checked = value as ProtobaseConfig
  if (!issues.some(({ path }) => path === '') && Array.isArray(checked.modules)) {
    const checkModule = (module: AppModule, place: string): AppModule => {
      if (typeof module !== 'object' || !module) return module
      const contribution = module.config
      if (contribution === undefined) return module
      const { value, issues } = runtimeOptions(contribution, configEnv.env)
      if (issues.length) {
        const file = module.manifest ? moduleLabel(module) : `${label} · ${place}.config`
        problems.push(...issues.map((issue) => ({ ...issue, file })))
        return module
      }
      // Copy the contribution without reading the module's other fields or changing the exported instance.
      return Object.create(Object.getPrototypeOf(module), {
        ...Object.getOwnPropertyDescriptors(module),
        config: { value, writable: true, enumerable: true, configurable: true },
      }) as AppModule
    }
    checked.modules = checked.modules.map((entry, i) => Array.isArray(entry)
      ? entry.map((module, j) => checkModule(module, `modules[${i}][${j}]`))
      : checkModule(entry, `modules[${i}]`))
  }
  if (problems.length) throw new ConfigOptionsError(problems)
  return checked
}
