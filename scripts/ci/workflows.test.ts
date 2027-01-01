import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

declare const Bun: { YAML: { parse(text: string): unknown } }

type WorkflowJob = {
  permissions?: Record<string, string>
  uses?: string
  steps?: Array<{ run?: string; uses?: string }>
}

type Workflow = {
  permissions?: Record<string, string>
  jobs?: Record<string, WorkflowJob>
}

const root = path.resolve(import.meta.dirname, '..', '..')
const workflowsDir = path.join(root, '.github/workflows')
const workflowFiles = readdirSync(workflowsDir)
  .filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'))
  .sort()

const parseWorkflow = (file: string): Workflow =>
  Bun.YAML.parse(readFileSync(path.join(workflowsDir, file), 'utf8')) as Workflow

const externalReusableUses = (workflow: Workflow): string[] =>
  Object.values(workflow.jobs ?? {})
    .map((job) => job.uses)
    .filter((uses): uses is string => typeof uses === 'string' && !uses.startsWith('./'))

const shaPin = /@[0-9a-f]{40}$/

describe('GitHub Actions workflows', () => {
  it.each(workflowFiles)('%s sets explicit permissions on the workflow or every job', (file) => {
    const workflow = parseWorkflow(file)
    if (workflow.permissions !== undefined) {
      expect(typeof workflow.permissions).toBe('object')
      return
    }
    const missing = Object.entries(workflow.jobs ?? {})
      .filter(([, job]) => job.permissions === undefined)
      .map(([name]) => name)
    expect(missing, `${file} has jobs without explicit permissions`).toEqual([])
  })

  it.each(workflowFiles)('%s pins external reusable workflows to a full commit SHA', (file) => {
    const unpinned = externalReusableUses(parseWorkflow(file)).filter((uses) => !shaPin.test(uses))
    expect(unpinned).toEqual([])
  })

  it('ci.yml uses minimal read-only contents permission', () => {
    expect(parseWorkflow('ci.yml').permissions).toEqual({ contents: 'read' })
  })

  it('ci.yml runs the calls, presets, Android JVM and iOS Swift test suites', () => {
    const ci = parseWorkflow('ci.yml')
    const allRuns = Object.values(ci.jobs ?? {})
      .flatMap((job) => job.steps ?? [])
      .map((step) => step.run ?? '')
      .join('\n')

    expect(allRuns).toContain('--project calls')
    expect(allRuns).toContain('--project presets')
    expect(allRuns).toContain('packages/mobile/android/jvm-tests.sh')
    expect(allRuns).toContain('ProtobaseMobileTests-Package')
  })
})
