import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { untypedImports } from './untyped-imports'

it("finds the project's imports of supplied packages that @protobase/types does not type", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-untyped-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const files = {
    'seed/members.ts': "import { hashPassword } from 'better-auth/crypto'\nimport { Kysely } from 'kysely'\nimport sharp from 'sharp'\n",
    'frames/map.tsx': "export * from '@protobase/ui/frame'\nimport { page } from '@protobase/layout'\n",
    'scripts/token.mjs': "const { sign } = await import('hono/jwt')\nconst { betterAuth } = require('better-auth')\n",
    'node_modules/pkg/index.js': "import 'hono/logger'\n",
    '.protobase/generated.ts': "import 'hono/logger'\n",
  }
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
    await writeFile(path.join(dir, file), text)
  }
  expect(Object.fromEntries(await untypedImports(dir))).toEqual({
    '@protobase/ui': ['@protobase/ui/frame'],
    'better-auth': ['better-auth', 'better-auth/crypto'],
    hono: ['hono/jwt'],
  })
})
