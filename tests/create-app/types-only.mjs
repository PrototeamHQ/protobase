import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// What the runtime supplies and @protobase/types leaves out: an app that imports one by name installs its package.
const untyped = ['@protobase/schema/internal', 'better-auth', 'aip-parsers', '@hono/node-server', '@modelcontextprotocol/server', '@scalar/hono-api-reference', '@react-email/render']

const maxBytes = 10_000_000

// A type that is `any` where the package lost a declaration takes each of these, which fails its @ts-expect-error. The
// calls of Better Auth's API and of the chat module without one are right.
const mistakes = `/** @jsxImportSource @protobase/layout */
import { loadProjectAuth } from '@protobase/cli/auth'
import { defineConfig } from '@protobase/config'
import { Page, Table, page } from '@protobase/layout'
import { chat } from '@protobase/modules'
import { defineEmail, defineFunction, defineJob } from '@protobase/server'
import { functionApp } from '@protobase/server/function-app'
import { pushMessage } from '@protobase/server/notifications'
import { storageProvider } from '@protobase/server/storage'
import { tcpBridge } from '@protobase/server/tcp-bridge'
import { defineTemplate } from '@protobase/server/template'
import { listRecordsTool } from '@protobase/server/tools'
import type { JWTPayload } from 'jose'
import { Kysely } from 'kysely'
import pg from 'pg'
import postgres from 'postgres'
import React, { type ReactNode } from 'react'
import { Button } from 'react-email'
import sharp from 'sharp'
import { z } from 'zod'

const auth = await loadProjectAuth('.')
export const session = await auth.api.getSession({ headers: new Headers() })
export const email: string | undefined = session?.user.email
export const signedIn: { token: string } = await auth.api.signInEmail({ body: { email: 'a@example.com', password: 'secret' } })
export const withModule = defineConfig({ modules: [chat()] })
// @ts-expect-error
export const moduleOptions = chat({ no_such_option: true })
// @ts-expect-error
export const field = session?.user.no_such_field
// @ts-expect-error
export const body = auth.api.signInEmail({ body: { email: 3, password: 'secret' } })
// @ts-expect-error
export const endpoint = auth.api.noSuchEndpoint()
// @ts-expect-error
export const store: number = auth.options.database
// @ts-expect-error
export const helpers: number[] = [defineEmail]
// @ts-expect-error
export const functions: number[] = [defineFunction]
// @ts-expect-error
export const jobs: number[] = [defineJob]
// @ts-expect-error
export const app: number[] = [functionApp]
// @ts-expect-error
export const push: number[] = [pushMessage]
// @ts-expect-error
export const storage: number[] = [storageProvider]
// @ts-expect-error
export const bridge: number[] = [tcpBridge]
// @ts-expect-error
export const template: number[] = [defineTemplate]
// @ts-expect-error
export const tool: number[] = [listRecordsTool]
// @ts-expect-error
export const token: JWTPayload = { exp: 'soon' }
// @ts-expect-error
export const db: number = new Kysely<{}>({} as never)
// @ts-expect-error
export const pool = new pg.Pool({ max: 'three' })
// @ts-expect-error
export const sql = postgres('', { max: 'three' })
// @ts-expect-error
export const node: ReactNode = () => {}
// @ts-expect-error
export const react: number = React.version
// @ts-expect-error
export const button = Button({ href: 3 })
// @ts-expect-error
export const image = sharp('photo.jpg').resize('wide')
// @ts-expect-error
export const text: number = z.string().parse('')
// @ts-expect-error
export const columns = page('mistakes', <Page title="Mistakes"><Table resource="orders" columns={['no_such_field']} /></Page>)
// @ts-expect-error
export const resources = page('mistakes', <Page title="Mistakes"><Table resource="no_such_resource" /></Page>)
`

const sizeOf = (dir) => readdirSync(dir, { recursive: true }).reduce((bytes, name) => {
  const entry = statSync(path.join(dir, name))
  return entry.isFile() ? bytes + entry.size : bytes
}, 0)

/**
 * Checks `app`, made from the ERP preset, with nothing installed but the packed @protobase/types: with the CLI and the
 * TypeScript of `tools`, another project, it type-checks as cloned. `protobase types` then loads the modules the config
 * selects and the app's resources, so the app installs @protobase/modules, and `image`, the folder above it, what draws
 * its PDF. It type-checks on the same types after that, and refuses mistakes. `packages` are the packed ones by name.
 */
export const checkTypesOnly = async ({ app, image, packages, tools, run }) => {
  const bin = (name) => path.join(tools, 'node_modules/.bin', name)
  const devDependencies = { '@protobase/types': packages['@protobase/types'] }
  writeFileSync(path.join(app, 'package.json'), JSON.stringify({ type: 'module', devDependencies }))
  // The preset's tests import vitest, which an app installs itself.
  writeFileSync(path.join(app, 'tsconfig.json'), JSON.stringify({ extends: '@protobase/types/tsconfig.json', exclude: ['node_modules', 'dist', '**/*.test.ts', 'vitest*.ts'] }))
  await run(app, 'bun', 'install')
  const modules = path.join(app, 'node_modules')
  const bytes = sizeOf(modules)
  assert.ok(bytes < maxBytes, `node_modules takes ${bytes} bytes`)

  const { paths } = JSON.parse(readFileSync(path.join(modules, '@protobase/types/tsconfig.json'), 'utf8')).compilerOptions
  const supplied = JSON.parse(readFileSync(path.join(tools, 'node_modules/@protobase/cli/dist/host-modules.json'), 'utf8'))
  assert.deepEqual(supplied.filter((id) => !(id in paths)).sort(), [...untyped].sort())

  await run(app, bin('tsc'), '--noEmit')
  writeFileSync(path.join(app, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/modules': packages['@protobase/modules'] }, devDependencies }))
  await run(app, 'bun', 'install', '--omit', 'peer')
  assert.deepEqual(readdirSync(path.join(modules, '@protobase')).sort(), ['modules', 'types'])
  writeFileSync(path.join(image, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/documents': packages['@protobase/documents'] }, overrides: packages }))
  await run(image, 'bun', 'install', '--omit', 'peer')
  await run(app, bin('protobase'), 'types')
  writeFileSync(path.join(app, 'mistakes.tsx'), mistakes)
  await run(app, bin('tsc'), '--noEmit')
}
