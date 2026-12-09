// The executable the image runs, built from this checkout as docker/protobase/Dockerfile builds it from a release: the
// serve runtime bundled for Bun, then compiled. CI builds it once per run, and the tests of what a deployed app runs
// start it from PROTOBASE_SERVE_EXECUTABLE (docs/ci.md).
//
//   bun scripts/serve-executable/main.ts <executable to write>
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildServeRuntime } from '../../packages/cli/src/build/serve-runtime'
import { compileServeRuntime } from './compile'

const outFile = process.argv[2]
if (!outFile) throw new Error('usage: bun scripts/serve-executable/main.ts <executable to write>')

const dir = await mkdtemp(path.join(tmpdir(), 'protobase-serve-executable-'))
const runtime = path.join(dir, 'protobase-serve.js')
await buildServeRuntime({ outFile: runtime, bun: true })
await compileServeRuntime(runtime, path.resolve(outFile))
await rm(dir, { recursive: true, force: true })
