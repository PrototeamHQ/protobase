import type { ConfigEnv, ProtobaseConfig } from '@protobase/config'
import { AppError } from '@protobase/server'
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
  if (issues.length) throw new ConfigOptionsError(issues.map((issue) => ({ ...issue, file: label })))
  return value as ProtobaseConfig
}
