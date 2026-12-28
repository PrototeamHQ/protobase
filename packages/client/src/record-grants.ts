import type { KeyValue } from '@protobase/schema'
import type { Transport } from './transport'

export type GrantKey = KeyValue | KeyValue[]
export type GrantSummary = { memberId: string; records: number; wildcards: number; full: boolean }
export type GrantResource = { name: string; parent?: string; plural?: string; actions: string[]; labels: Record<string, string> }
export type GrantNode = {
  key: GrantKey
  record?: Record<string, unknown>
  actions: { name: string; delegable: boolean }[]
  below: number
  allBelow: string[]
  fromAll: GrantKey[][]
  allowed: string[]
}
export type GrantBranch = {
  memberId: string
  branch: GrantKey[]
  fields: string[]
  afterKey?: GrantKey
  pick?: { filter?: string; pageToken?: string }
}

export const recordGrantsClient = (send: Transport) => {
  const post = async <T>(operation: string, body: unknown) =>
    (await send({ method: 'POST', path: '/record-grants/' + operation, system: true, body })).json() as Promise<T>
  return {
    summary: () => post<{ members: GrantSummary[]; resources: GrantResource[] }>('list', { summary: true }),
    branch: (input: GrantBranch) => post<{ nodes: GrantNode[]; nextKey?: GrantKey; nextPageToken?: string }>('list', input),
    change: (operation: 'grant' | 'revoke', memberId: string, right: GrantKey[]) =>
      post<{ changed: boolean }>(operation, { memberId, right, all: right.some((key, i) => i % 2 && key === '*') }),
  }
}
