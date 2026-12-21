import { describe, expect, it } from 'vitest'
import { FlowEnded, reportedFailure } from './flow-ended'

describe("a flow's failure as `@action.<name>.error` reads it", () => {
  it("is the failed call's own, not the wrapper of a call that ended the flow in the app's words", () => {
    const refused = new Error('The token is not valid')
    expect(reportedFailure(new FlowEnded(refused))).toBe(refused)
    expect(reportedFailure(refused)).toBe(refused)
  })
})
