import { describe, expect, it } from 'vitest'
import { Dialog, dialog } from './dialog'
import { flowStepProblems } from './flow-steps'
import { Input } from './form-inputs'
import { models } from './testing/models'

const repository = dialog('repository', Dialog({ title: 'Repository', submit: [{ text: 'Next' }], children: Input({ name: 'repository', label: 'Repository' }) })).toModel()
const branch = (props: { back?: string; backTo?: string }) => dialog('branch', Dialog({ title: 'Branch', submit: [{ text: 'Link' }], ...props, children: Input({ name: 'branch', label: 'Branch' }) })).toModel()
const problems = (last: ReturnType<typeof branch>) => flowStepProblems([{ dialog: 'repository' }, { call: 'check' }, { dialog: 'branch' }], models.messages, [repository, last], () => true)

describe("a flow dialog's backTo", () => {
  it('names a dialog of a step before it, with words to go back by', () => {
    expect(problems(branch({ back: 'Back', backTo: 'repository' }))).toEqual([])
    expect(problems(branch({ back: 'Back', backTo: 'repo' }))).toEqual(['step 3: dialog "branch" goes back to "repo", which is no dialog of a step before it in this flow'])
    expect(problems(branch({ backTo: 'repository' }))).toEqual(['step 3: dialog "branch" has backTo but no back, the button\'s words that go back'])
  })
})
