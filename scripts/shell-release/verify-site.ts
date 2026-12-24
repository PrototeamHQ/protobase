import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { releaseSignatureFile, releaseSignatureHeader, releaseStatementFile } from '@protobase/schema/internal'

export async function verifyShellSite(shellFolder: string, origin: string, { intervalMs = 5_000, timeoutMs = 120_000 } = {}) {
  const signature = await readFile(path.join(shellFolder, releaseSignatureFile), 'utf8')
  const files = await Promise.all([releaseStatementFile, 'index.html'].map(async (file) => ({
    file,
    url: new URL(`/${file}`, origin),
    local: await readFile(path.join(shellFolder, file)),
  })))

  const deadline = AbortSignal.timeout(timeoutMs)
  let lastFailure: PromiseRejectedResult | undefined
  for (;;) {
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(60_000)])
    const checks = await Promise.allSettled(files.map(async ({ file, url, local }) => {
      const response = await fetch(url, { redirect: 'manual', signal })
      if (response.status !== 200) {
        await response.body?.cancel()
        throw new Error(`The shell site returned HTTP ${response.status} for /${file} (expected 200).`)
      }
      const bytesMatch = local.equals(Buffer.from(await response.arrayBuffer()))
      const signatureMatches = file !== releaseStatementFile || response.headers.get(releaseSignatureHeader) === signature
      if (!bytesMatch) throw new Error(`The shell site's /${file} differs from the release archive.`)
      if (!signatureMatches) throw new Error(`The shell site's ${releaseSignatureHeader} differs from the release archive.`)
    }))
    const failure = checks.find((check) => check.status === 'rejected')
    if (!failure) return
    if (deadline.aborted) throw (lastFailure ?? failure).reason
    lastFailure = failure

    try {
      await sleep(intervalMs, undefined, { signal: deadline })
    } catch {
      throw failure.reason
    }
  }
}

if (import.meta.main) {
  const [shellFolder, origin] = process.argv.slice(2)
  if (!shellFolder || !origin) throw new Error('Usage: bun scripts/shell-release/verify-site.ts <shell folder> <origin>')
  await verifyShellSite(shellFolder, origin)
}
