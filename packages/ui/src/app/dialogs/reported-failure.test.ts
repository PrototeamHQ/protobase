import { describe, expect, it } from 'vitest'
import { ApiError } from '@protobase/client'
import { StepUpDeclined } from '../step-up-prompt'
import { FlowEnded, isFlowFailure, reportedFailure } from './flow-ended'

describe("a flow's failure as `@action.<name>.error` reads it", () => {
  it("is the failed call's own, not the wrapper of a call that ended the flow in the app's words", () => {
    const refused = new Error('The token is not valid')
    expect(reportedFailure(new FlowEnded(refused))).toBe(refused)
    expect(reportedFailure(refused)).toBe(refused)
  })
})

describe('what counts as a failure of a flow', () => {
  const problem = (slug: string) => new ApiError({ type: `urn:protobase:problem:${slug}`, title: 'Refused', status: 403, detail: 'No' })

  it('is a refusal, but not a question to confirm it is them, asked or closed', () => {
    expect(isFlowFailure(problem('forbidden'))).toBe(true)
    expect(isFlowFailure(problem('strong-sign-in-required'))).toBe(false)
    expect(isFlowFailure(new StepUpDeclined())).toBe(false)
  })
})
