/** What an input holds after a scan: the code alone, or with `lines` the code on a line of its own under what was there. */
export const addedCode = (value: unknown, code: string, lines: boolean) => {
  const text = value === undefined || value === null ? '' : String(value)
  if (!lines || text.trim() === '') return code
  return text.endsWith('\n') ? `${text}${code}` : `${text}\n${code}`
}
