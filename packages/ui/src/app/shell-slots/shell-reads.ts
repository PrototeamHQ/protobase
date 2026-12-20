import { useQueries } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { evaluateCondition, parseCondition, scopeValue, type ShellRead, type ShellReadPoll } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useClient } from '../../data/api-provider'
import { functionReadKey, queryText } from '../dialogs/flow-steps'
import { filledValue } from '../dialogs/form-scope'
import { useRouter } from '../router'

type Address = Readonly<Record<string, string>>

/**
 * A read's query with `{{@params.<name>}}` filled from the page's address, as a `FunctionData` fills its own: a whole
 * slot without a value leaves its parameter out, so a part reading the same function with the same query shares the
 * shell's answer, and draws at once from it.
 */
export const filledShellQuery = (query: ShellRead['query'], address: Address): Record<string, string> =>
  queryText(Object.fromEntries(Object.entries(query ?? {}).map(([key, value]) => [key, filledValue({ stack: [], params: address }, value, wholePlaceholder)])))

/** Whether `when` holds of the page's address and, for a poll's `until`, of the read's answer. */
export const shellConditionHolds = (when: string, address: Address, data: Readonly<Record<string, unknown>> = {}) => {
  const parsed = parseCondition(when)
  if (!parsed.ok) return false
  const scope = { stack: [], params: address, data }
  return evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((path) => [path, scopeValue(scope, path)])))
}

/** A poll of one read: the address it started at and the query it reads there, how many reads it made, and whether it ended. */
type Poll = { at: string; query: Record<string, string>; since: number; tries: number; done: boolean }

/** A poll after one more read, `answer` at `stamp`: done once `until` holds of it or it reached its `times`. */
export const pollAfter = (poll: Poll, spec: ShellReadPoll, name: string, address: Address, answer: unknown, stamp: number): Poll => {
  const tries = poll.tries + 1
  const settled = answer !== undefined && shellConditionHolds(spec.until, address, { [name]: answer })
  return { ...poll, since: stamp, tries, done: settled || tries >= spec.times }
}

/**
 * The shell's function reads as the reader, once for the page however many regions read them, by name. A read whose
 * poll's `when` holds of the address the page opens at reads again every `every` seconds while the tab is in view, from
 * that address to the end, and holds nothing until its `until` holds of the answer or it read `times` times. A read that
 * fails holds nothing, so what reads it holds for nobody, as a comparison with a missing field.
 */
export const useShellReads = (reads: Readonly<Record<string, ShellRead>> = {}): Record<string, unknown> => {
  const client = useClient()
  const { path, params } = useRouter()
  const here = params.size > 0 ? `${path}?${params}` : path
  const address = useMemo(() => Object.fromEntries(params), [params])
  const entries = Object.entries(reads)
  const [polls, setPolls] = useState<Readonly<Record<string, Poll>>>({})

  // A poll starts at each address its `when` holds of, and keeps reading there once the address moves on
  useEffect(() => {
    const starting = entries.filter(([name, read]) => read.poll && polls[name]?.at !== here && shellConditionHolds(read.poll.when, address))
    if (starting.length === 0) return
    const since = Date.now()
    setPolls((current) => ({ ...current, ...Object.fromEntries(starting.map(([name, read]) => [name, { at: here, query: filledShellQuery(read.query, address), since, tries: 0, done: false }])) }))
    // The reads are the shell's, fixed for the page; a poll starts on a move to another address
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here, reads])

  const answers = useQueries({
    queries: entries.map(([name, read]) => {
      const poll = polls[name]
      const query = poll ? poll.query : filledShellQuery(read.query, address)
      return {
        queryKey: functionReadKey('', read.function, query),
        queryFn: () => client.invoke<unknown>(read.function, { query }),
        retry: false,
        refetchInterval: poll && !poll.done && read.poll ? read.poll.every * 1000 : (false as const),
      }
    }),
  })

  // Each read a poll makes after it started counts, its answer or its failure
  const stamps = answers.map((answer) => Math.max(answer.dataUpdatedAt, answer.errorUpdatedAt)).join()
  useEffect(() => {
    setPolls((current) => {
      const moved = entries.flatMap(([name, read], index): Array<[string, Poll]> => {
        const poll = current[name]
        const answer = answers[index]
        const stamp = answer ? Math.max(answer.dataUpdatedAt, answer.errorUpdatedAt) : 0
        if (!poll || poll.done || !read.poll || !answer || stamp <= poll.since) return []
        return [[name, pollAfter(poll, read.poll, name, address, answer.isError ? undefined : answer.data, stamp)]]
      })
      return moved.length === 0 ? current : { ...current, ...Object.fromEntries(moved) }
    })
    // A new read is a new stamp
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamps])

  const shown = entries.map(([name], index) => (polls[name] && !polls[name]!.done ? undefined : answers[index]?.data))
  const key = JSON.stringify(shown)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => Object.fromEntries(entries.flatMap(([name], index) => (shown[index] === undefined ? [] : [[name, shown[index]]]))), [key])
}
