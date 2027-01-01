import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pageMarkdown } from '../../docs/website/src/markdown/page-markdown'

const packages = join(import.meta.dirname, '../../packages')

interface Manifest {
  protobaseModule?: { package: string; export: string; description: string }[]
}

describe('the ready-made modules page', () => {
  it('lists every module a package here publishes, with its own description', () => {
    const published = readdirSync(packages).flatMap((dir) => (JSON.parse(readFileSync(join(packages, dir, 'package.json'), 'utf8')) as Manifest).protobaseModule ?? [])
    const page = pageMarkdown({ title: 'Modules', body: '<ModuleList />', filePath: 'modules.mdx' })
    expect(published.length).toBeGreaterThan(0)
    expect(page).toBe(`# Modules\n\n${published.map((module) => `- \`${module.export}()\` from \`${module.package}\`: ${module.description}`).join('\n')}\n`)
  })
})
