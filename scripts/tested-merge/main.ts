// `bun scripts/tested-merge/main.ts`: whether HEAD, main's pushed commit, was tested as a pull request's head (see
// tested-merge.ts). It prints why, and writes tested=true or tested=false to $GITHUB_OUTPUT. The release workflow's
// tested job runs it with GH_TOKEN.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { api } from '../release-speed/github'
import { testedMerge } from './tested-merge'

const root = path.join(import.meta.dirname, '..', '..')
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()

const { tested, reason } = testedMerge(git('rev-parse', 'HEAD'), git('rev-parse', 'HEAD^{tree}'), api)
console.log(tested ? `${reason}: skipping the checks` : `${reason}: running the checks`)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `tested=${tested}\n`)
