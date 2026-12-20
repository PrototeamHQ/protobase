import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@protobase/client'
import { viewActions as a } from '@protobase/schema/internal'
import { StepUpDeclined } from '../step-up-prompt'
import { reportFlowFailure } from './flow-report'

const reported = vi.hoisted(() => [] as Array<{ error: unknown; tags: unknown; contexts?: unknown }>)
vi.mock('../error-reporting', () => ({ reportError: (error: unknown, tags?: unknown, contexts?: unknown) => reported.push({ error, tags, ...(contexts !== undefined && { contexts }) }) }))

const refused = new ApiError({ type: 'urn:protobase:problem:bad-gateway', title: 'Bad Gateway', status: 502, detail: 'The app did not answer' })

describe("a flow's failure reported to error tracking", () => {
  beforeEach(() => {
    reported.length = 0
  })

  it('goes with its own tags when the flow asks for it', () => {
    reportFlowFailure(a.flow('open', { label: 'Open', report: { tags: { button: 'open_button' } }, steps: [{ call: 'open-app' }] }), refused)
    reportFlowFailure(a.flow('open', { label: 'Open', report: true, steps: [{ call: 'open-app' }] }), refused)
    expect(reported).toEqual([{ error: refused, tags: { button: 'open_button' } }, { error: refused, tags: undefined }])
  })

  it('is not sent for a flow that does not ask, a step-up closed, or one the server asks for', () => {
    reportFlowFailure(a.flow('open', { label: 'Open', steps: [{ call: 'open-app' }] }), refused)
    const asking = a.flow('open', { label: 'Open', report: true, steps: [{ call: 'open-app' }] })
    reportFlowFailure(asking, new StepUpDeclined())
    reportFlowFailure(asking, new ApiError({ type: 'urn:protobase:problem:strong-sign-in-required', title: 'Forbidden', status: 403, minutes: 15 }))
    expect(reported).toEqual([])
  })

  it('leaves out the refusals it names by slug or status, and reports the rest', () => {
    const open = a.flow('open', { label: 'Open', report: { except: ['unauthenticated', 'trial-ended', '409'] }, steps: [{ call: 'open-app' }] })
    reportFlowFailure(open, new ApiError({ type: 'urn:protobase:problem:unauthenticated', title: 'Unauthorized', status: 401 }))
    reportFlowFailure(open, new ApiError({ type: 'urn:protobase:problem:trial-ended', title: 'Payment Required', status: 402 }))
    reportFlowFailure(open, new ApiError({ type: 'urn:protobase:problem:conflict', title: 'Conflict', status: 409 }))
    reportFlowFailure(open, refused)
    expect(reported).toEqual([{ error: refused, tags: undefined }])
  })

  it('carries its contexts, their slots filled from the record it runs on', () => {
    const open = a.flow('open', { label: 'Open', report: { tags: { open_button: 'app-list' }, contexts: { open: { app: '{{id}}', button: 'app-list' } } }, steps: [{ call: 'open-app' }] })
    reportFlowFailure(open, refused, (path) => (path === 'id' ? 'a7' : undefined))
    expect(reported).toEqual([{ error: refused, tags: { open_button: 'app-list' }, contexts: { open: { app: 'a7', button: 'app-list' } } }])
  })
})
