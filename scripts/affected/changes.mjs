import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { isModule } from './graph.mjs'
import { edges, readByNoTest, runEverything } from './rules.mjs'

export const root = path.resolve(import.meta.dirname, '..', '..')

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)

export const matches = (file, globs) => globs.some((glob) => path.matchesGlob(file, glob))

export const absolute = (file) => path.join(root, file)

export const tracked = git('ls-files')

/**
 * The files changed since `base`, a commit, up to the working tree: what the commits since their merge base and the
 * uncommitted changes add, change, delete or rename, both names of a rename.
 */
export const changedSince = (base) => {
  const [mergeBase] = git('merge-base', base, 'HEAD')
  return [...new Set([...git('diff', '--name-only', '--no-renames', mergeBase), ...git('ls-files', '--others', '--exclude-standard')])].sort()
}

/** The files the commits since `base` changed, without what a job has written since. */
export const changedInCommits = (base) => git('diff', '--name-only', '--no-renames', base, 'HEAD')

/**
 * The globs a rule names, as the tracked files they match. A glob that matches none fails, so a rule cannot go quiet
 * when the files it names move.
 */
export const trackedFiles = (globs) =>
  globs.flatMap((glob) => {
    const files = tracked.filter((file) => path.matchesGlob(file, glob))
    if (files.length === 0) throw new Error(`${glob} in scripts/affected/rules.mjs matches no file`)
    return files
  })

/** The edges of rules.mjs with their modules as absolute paths, and a lookup of a module's edges. */
export const resolveEdges = (list = edges) => {
  const resolved = list.map((edge) => {
    trackedFiles(edge.reads ?? [])
    return {
      from: new Set(trackedFiles(edge.from).map(absolute)),
      loads: trackedFiles(edge.loads ?? []).map(absolute),
      starts: trackedFiles(edge.starts ?? []).map(absolute),
      reads: edge.reads ?? [],
    }
  })
  return { edges: resolved, edgesOf: (file) => resolved.filter((edge) => edge.from.has(file)) }
}

/** Why `changed` runs every test, or undefined: a file all tests depend on, or one no rule says which tests read. */
export const everythingReason = (changed) => {
  const config = changed.find((file) => matches(file, runEverything))
  if (config) return `${config} changed, which every test depends on`
  const unread = changed.find((file) => !isModule(file) && !matches(file, readByNoTest) && !edges.some((edge) => matches(file, edge.reads ?? [])))
  if (unread) return `${unread} changed, which is no module and which no rule in scripts/affected/rules.mjs says which tests read`
  return undefined
}

// The commit an environment variable names, or undefined when it is unset; it fails on one git does not know.
const commitIn = (variable) => {
  const base = process.env[variable]
  if (!base) return
  git('rev-parse', '--verify', `${base}^{commit}`)
  return base
}

/** The commit the changes count from, or undefined to run everything. */
export const checkBase = () => commitIn('CHECK_BASE')

/**
 * The commit before the merge that a run of everything on main checks, or undefined in any other run: what a pull
 * request of that change counts its changes from.
 */
export const pullRequestBase = () => commitIn('PULL_REQUEST_BASE')

/** Prints `lines` as a group the GitHub Actions log folds, or plainly elsewhere. */
export const printGroup = (title, lines) => {
  const folded = process.env.GITHUB_ACTIONS === 'true'
  console.log(folded ? `::group::${title}` : title)
  for (const line of lines) console.log(`  ${line}`)
  if (folded) console.log('::endgroup::')
}
