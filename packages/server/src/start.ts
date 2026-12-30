import type { CreateAdminInput } from './create-admin'
import type { JobsRuntime, StartJobsOptions } from './jobs/runtime'
import type { Admin } from './types'

/** Loads the server and constructs the app, including its startup checks. */
export const createAdmin = async (input: CreateAdminInput): Promise<Admin> => {
  const server = await import('./create-admin')
  return server.createAdmin(input)
}

/** Starts the jobs runtime when the process needs a queue. */
export const startJobs = async (options: StartJobsOptions): Promise<JobsRuntime> => {
  const jobs = await import('./jobs/runtime')
  return jobs.startJobs(options)
}

export const storeFile: typeof import('./files/store-file').storeFile = async (...args) =>
  (await import('./files/store-file')).storeFile(...args)

export const startWorkflow: typeof import('./workflows/start-workflow').startWorkflow = async (...args) =>
  (await import('./workflows/start-workflow')).startWorkflow(...args)

export const recordUserConsent: typeof import('./consent/record-user-consent').recordUserConsent = async (...args) =>
  (await import('./consent/record-user-consent')).recordUserConsent(...args)

export const renderVariant: typeof import('./files/images').renderVariant = async (...args) =>
  (await import('./files/images')).renderVariant(...args)

export const thumbHash: typeof import('./files/images').thumbHash = async (...args) =>
  (await import('./files/images')).thumbHash(...args)

export const onDoNotDisturb = async (...args: Parameters<typeof import('./status/do-not-disturb').onDoNotDisturb>) =>
  (await import('./status/do-not-disturb')).onDoNotDisturb(...args)
