// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { Form, Input } from '@protobase/layout'
import type { ParamChange } from '../pages/page-params'
import { KeepAnswers } from './kept-answers'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const form = Form({ submit: 'Import', call: 'import', keepAnswers: true, children: Input({ name: 'address', label: 'Host' }) })

describe('KeepAnswers', () => {
  it('takes an answer emptied, such as by starting a call over, out of the address at once', () => {
    const changes: ParamChange[] = []
    const root = createRoot(document.createElement('div'))
    const given = { address: 'esx1' }
    act(() => root.render(<KeepAnswers tree={form} values={{ address: 'esx1' }} given={given} replace={(change) => changes.push(change)} />))
    expect(changes).toEqual([])
    act(() => root.render(<KeepAnswers tree={form} values={{ address: undefined }} given={given} replace={(change) => changes.push(change)} />))
    expect(changes).toEqual([{ address: undefined }])
    act(() => root.unmount())
  })
})
