import { pinnedAssets, type PinnedRelease, type PinnedTool } from './pinned-tool'

/**
 * The pinned release of `tool` of `version` from its SHA256SUMS, as `sha256sum` writes it (`<hash>  <file>` per line):
 * the sha256 of every supported machine's asset, failing when one is missing, so no machine is left without a check.
 */
export const releaseFromSums = (tool: Pick<PinnedTool, 'name' | 'asset'>, version: string, sums: string): PinnedRelease => {
  const listed = new Map<string, string>()
  for (const line of sums.split('\n')) {
    const match = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line.trim())
    if (match) listed.set(match[2]!, match[1]!)
  }
  const assets = pinnedAssets(tool.asset)
  const missing = assets.filter((asset) => !listed.has(asset))
  if (missing.length) throw new Error(`the SHA256SUMS of ${tool.name} v${version} lists no ${missing.join(', ')}`)
  return { version, sha256: Object.fromEntries(assets.map((asset) => [asset, listed.get(asset)!])) }
}
