import { describe, expect, it, vi } from 'vitest'
import type { FormAsked, FormSource } from '@protobase/schema'
import type { FormsRuntime } from './runtime'
import { takenOf } from './list-forms'

const source = (names: readonly string[], batched: boolean) => {
  const find = vi.fn(async (_: unknown, { name }: FormAsked) => (names.includes(name) ? ({} as never) : undefined))
  const opens = vi.fn(async (_: unknown, asked: readonly FormAsked[]) => asked.filter(({ name }) => names.includes(name)))
  return { kind: 'form_source' as const, find, ...(batched && { opens }) } satisfies FormSource
}

describe('the forms listed at an address that opens another', () => {
  const asked = Array.from({ length: 50 }, (_, index) => ({ name: `form-${index}` }))

  it('are asked of each earlier source in one query, without those already taken', async () => {
    const [first, second, last] = [source(['form-1'], true), source(['form-2'], true), source([], true)]
    const places = { forms: new Map([['form-0', {}]]), sources: [first, second, last] } as unknown as FormsRuntime
    expect([...(await takenOf({} as never, undefined as never, places, 2, asked))].map(({ name }) => name)).toEqual(['form-0', 'form-1', 'form-2'])
    expect([first.opens, second.opens, last.opens].map((opens) => opens!.mock.calls.map(([, names]) => names.length))).toEqual([[49], [48], []])
    for (const { find } of [first, second, last]) expect(find).not.toHaveBeenCalled()
  })

  it('are asked one by one of a source that cannot answer for several', async () => {
    const first = source(['form-1'], false)
    expect([...(await takenOf({} as never, undefined as never, { forms: new Map(), sources: [first, first] } as unknown as FormsRuntime, 1, asked.slice(0, 3)))].map(({ name }) => name)).toEqual(['form-1'])
    expect(first.find).toHaveBeenCalledTimes(3)
  })
})
