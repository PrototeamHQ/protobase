/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { defaultCycleProblems } from './check-input-defaults'
import { Dialog, dialog } from './dialog'
import { Input } from './form-inputs'

describe('defaultCycleProblems', () => {
  it('searches each input once per start, so defaults that each read the next two settle quickly', () => {
    // 40 inputs, each default reading the next two: without a shared search this takes about 2^40 steps
    const count = 40
    const inputs = Array.from({ length: count }, (_, index) => <Input name={`i${index}`} label={`I${index}`} defaultValue={index < count - 2 ? `{{@form.i${index + 1}}} {{@form.i${index + 2}}}` : 'end'} />)
    const tree = dialog('chain', <Dialog title="Chain">{inputs}</Dialog>).toModel().tree
    const started = performance.now()
    expect(defaultCycleProblems(tree)).toEqual([])
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
