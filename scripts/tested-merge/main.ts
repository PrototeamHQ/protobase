// `bun scripts/tested-merge/main.ts`: whether HEAD, main's pushed commit, was tested as a pull request's head (see
// tested-merge.ts). It prints why, and writes tested=true or tested=false to $GITHUB_OUTPUT. The release workflow's
// tested job runs it with GH_TOKEN, on a checkout that holds HEAD's parent.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { api } from '../release-speed/github'
import { testedMerge, type BaseChanges } from './tested-merge'

const root = path.join(import.meta.dirname, '..', '..')
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()

const [owner, name] = (process.env.GITHUB_REPOSITORY ?? 'PrototeamHQ/protobase').split('/')
const query = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { timelineItems(itemTypes: [BASE_REF_CHANGED_EVENT]) { filteredCount } } }
}`
// filteredCount counts the events of the given types; totalCount would count every timeline item.
const baseChanges: BaseChanges = (number) =>
  Number(
    execFileSync(
      'gh',
      ['api', 'graphql', '-f', `query=${query}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `number=${number}`, '--jq', '.data.repository.pullRequest.timelineItems.filteredCount'],
      { encoding: 'utf8' },
    ),
  )

const { tested, reason } = testedMerge(git('rev-parse', 'HEAD'), git('rev-parse', 'HEAD^'), git('rev-parse', 'HEAD^{tree}'), api, baseChanges)
console.log(tested ? `${reason}: skipping the checks` : `${reason}: running the checks`)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `tested=${tested}\n`)
