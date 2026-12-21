import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildShell } from '../../src/build/shell'

// The hosting platform's own client code, in a folder of its own outside the app: a top bar action that reads with the
// shell's query client and draws with its spinner and button class, and a slot around the signed-out pages.
const client = `import { buttonClass, defineInternalClient, Spinner, useQuery } from '@protobase/ui/internal'

// The plan read again in the shell's own query client, with the shell's spinner while it reads
const Upgrade = () => {
  const plan = useQuery({ queryKey: ['platform-plan'], queryFn: async () => 'free' })
  if (plan.isPending) return <Spinner />
  return <a className={buttonClass()} href="/upgrade">Upgrade to the platform plan</a>
}
const Around = ({ children }) => <div title="platform guest access">{children}</div>

export default defineInternalClient({ shellActions: Upgrade, beforeSignIn: Around })
`

// Every script of a built shell, joined.
const scripts = async (dir: string) => {
  const assets = path.join(dir, 'assets')
  const files = (await readdir(assets)).filter((name) => name.endsWith('.js'))
  return (await Promise.all(files.map((file) => readFile(path.join(assets, file), 'utf8')))).join('\n')
}

describe('a shell built with the hosting platform’s client code', () => {
  let root: string
  let code: string

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'protobase-internal-client-'))
    const entry = path.join(root, 'platform', 'client.tsx')
    await mkdir(path.dirname(entry), { recursive: true })
    await writeFile(entry, client)
    await buildShell(path.join(root, 'shell'), undefined, entry)
    code = await scripts(path.join(root, 'shell'))
  }, 180_000)

  afterAll(() => rm(root, { recursive: true, force: true }))

  // Its import of @protobase/ui/internal resolves to the shell's own modules, or the build would have failed
  it('carries that code in its own scripts', () => {
    expect(code).toContain('Upgrade to the platform plan')
    expect(code).toContain('platform guest access')
  })
})
