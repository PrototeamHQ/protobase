import { sourceTimeoutMs } from '../../data/use-source-metas'

/** How long a control waits for the reads its change started before it is free again: as long as the app waits for a source's `/meta`. */
export const readsWaitMs = sourceTimeoutMs

/**
 * Resolves once `reads` ended, such as the page reading again after a change, or once they took `ms`, so a read that
 * never answers holds nothing for good. A read that fails ends too: the block that draws it shows its failure.
 */
export const readsEnded = async (reads: Promise<unknown>, ms = readsWaitMs) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
  })
  await Promise.race([reads, waited]).finally(() => clearTimeout(timer))
}
