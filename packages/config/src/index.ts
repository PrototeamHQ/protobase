// `@protobase/config`: `defineConfig` and the types of `protobase.config.ts`, and nothing that runs besides it, so
// reading a config loads no more than this module and the config itself.
import type { JobDeclaration } from '@protobase/server'
import type { AuthConfig, ConfigEnv, ConfigSettings } from './config'
import type { ModuleSelection } from './modules'

export type { ModuleOptionIssue } from './module-options'
export { defineModule } from './modules'
export type { AppModule, ModuleManifest, ModuleRequirement, ModuleSelection, ModuleSetup } from './modules'

export type { AuthConfig, ConfigCommand, ConfigEnv, FilesConfig } from './config'

/** What protobase.config.ts describes. */
export type ProtobaseConfig = ConfigSettings & {
  /** Modules to enable, each configured with its typed constructor, or returned by a group. */
  modules?: readonly ModuleSelection[]
}

/** A config that reads the environment and knows which command is running. */
export type ConfigFunction = (configEnv: ConfigEnv) => ProtobaseConfig | Promise<ProtobaseConfig>

/** A project's config as a value or a function that returns it. */
export type ConfigInput = ProtobaseConfig | ConfigFunction

type AuthRoles = NonNullable<AuthConfig['roles']>
type DefaultAuthRoles = readonly ['admin', 'user']
type RoleName<Roles> = Roles extends readonly (infer Name extends string)[] ? Name : Extract<keyof Roles, string>

// Keep each job's arguments and check the directory roles against the roles declared in the same config.
type DefinedConfig<Jobs, Roles extends AuthRoles> = Omit<ProtobaseConfig, 'jobs' | 'auth'> & {
  jobs?: Jobs
  auth?: false | (Omit<AuthConfig, 'roles' | 'people'> & {
    roles?: Roles
    people?: readonly ('admin' | RoleName<NoInfer<Roles>>)[]
  })
}
type DefinedConfigFunction<Jobs, Roles extends AuthRoles> = (env: ConfigEnv) => DefinedConfig<Jobs, Roles> | Promise<DefinedConfig<Jobs, Roles>>

/**
 * Types `protobase.config.ts`'s default export and returns it as it is: a config, or a function of the command and the
 * environment that returns one, at once or as a promise. Its type keeps the jobs as written, so
 * `EnqueueJob<typeof config>` of `@protobase/server` knows their names and arguments.
 */
export function defineConfig<const Jobs extends Record<string, JobDeclaration> = {}, const Roles extends AuthRoles = DefaultAuthRoles>(config: DefinedConfig<Jobs, Roles>): DefinedConfig<Jobs, Roles>
export function defineConfig<const Jobs extends Record<string, JobDeclaration> = {}, const Roles extends AuthRoles = DefaultAuthRoles>(config: DefinedConfigFunction<Jobs, Roles>): DefinedConfigFunction<Jobs, Roles>
export function defineConfig(config: ProtobaseConfig | ConfigFunction) {
  return config
}
