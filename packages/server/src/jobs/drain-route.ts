import { Hono } from 'hono'
import { badRequest, HttpProblem, problemResponse, unauthorized } from '../problem'
import { bearerToken } from '../secrets/bearer-token'
import { sameSecret } from '../secrets/same-secret'
import type { JobsRuntime } from './runtime'

export const drainPath = '/api/jobs/drain'

const maxSeconds = 300

/**
 * `POST /api/jobs/drain?seconds=25`: runs the app's due jobs until none is left or `seconds` have passed, and answers
 * `{ drained, remaining, nextDue }`. For the operator of a host that lets the app sleep and wakes it for its jobs: it
 * takes the operator's `token` as a bearer token, never a user's.
 */
export const jobsDrainApp = ({ runtime, token }: { runtime: JobsRuntime; token: string }) =>
  new Hono().post(drainPath, async (c) => {
    const problem = (error: HttpProblem) => problemResponse(error, c.req.path)
    if (!(await sameSecret(bearerToken(c.req.header('authorization')), token))) return problem(unauthorized('Send the operator token as a bearer token'))
    const seconds = Number(c.req.query('seconds') ?? 25)
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > maxSeconds) return problem(badRequest('invalid-seconds', `seconds must be more than 0 and at most ${maxSeconds}`))
    if (!runtime.works) return problem(new HttpProblem(409, 'jobs-elsewhere', 'Conflict', 'This process runs no jobs (PROTOBASE_JOBS=false); drain the one that does'))
    const { drained, remaining, nextDue } = await runtime.drain(seconds)
    return c.json({ drained, remaining, nextDue: nextDue?.toISOString() ?? null })
  })
