const node = async () => ({ fs: await import('node:fs/promises'), path: await import('node:path') })

const codeOf = (error: unknown) => (error instanceof Error ? (error as { code?: unknown }).code : undefined)

/** The real path of `target`, through its nearest folder that exists, so a symlink anywhere above it is followed. */
export const realPath = async (target: string): Promise<string> => {
  const { fs, path } = await node()
  try {
    return await fs.realpath(target)
  } catch (error) {
    if (codeOf(error) !== 'ENOENT') throw error
    const parent = path.dirname(target)
    if (parent === target) throw error
    return path.join(await realPath(parent), path.basename(target))
  }
}

/** Whether the path `inner` is `outer` or lies in it, `sep` between their parts. */
export const isWithin = (inner: string, outer: string, sep: string) => inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : `${outer}${sep}`)
