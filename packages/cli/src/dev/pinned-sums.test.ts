import { describe, expect, it } from 'vitest'
import { changesAssets, changesTool } from './changes-release'
import { releaseFromSums } from './pinned-sums'
import { realtimeAssets, realtimeTool } from './realtime-release'

const hash = (n: number) => n.toString(16).padStart(64, '0')
const sums = (assets: string[]) => assets.map((asset, n) => `${hash(n)}  ${asset}`).join('\n')

describe('releaseFromSums', () => {
  it("pins every supported machine's asset, and nothing else the file lists", () => {
    expect(releaseFromSums(realtimeTool, '0.1.0', `${sums(realtimeAssets)}\n${hash(99)}  protobase-realtime-freebsd-amd64\n`)).toEqual({ version: '0.1.0', sha256: Object.fromEntries(realtimeAssets.map((asset, n) => [asset, hash(n)])) })
  })

  it('fails naming each supported asset the file does not list', () => {
    expect(() => releaseFromSums(realtimeTool, '0.1.0', sums(realtimeAssets.slice(1)))).toThrow('the SHA256SUMS of Protobase Realtime v0.1.0 lists no protobase-realtime-linux-amd64')
  })

  it("names the tool's own assets", () => {
    expect(releaseFromSums(changesTool, '0.1.1', sums(changesAssets)).sha256['protobase-changes-linux-amd64']).toBe(hash(0))
    expect(() => releaseFromSums(changesTool, '0.1.1', sums(realtimeAssets))).toThrow('the SHA256SUMS of protobase-changes v0.1.1 lists no protobase-changes-linux-amd64')
  })
})
