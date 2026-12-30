/** The line and column of an offset in a source file, both from 1, as an editor shows them. */
export const positionAt = (code: string, offset: number) => {
  const lines = code.slice(0, offset).split(/\r\n|\r|\n/)
  return { line: lines.length, column: lines.at(-1)!.length + 1 }
}
