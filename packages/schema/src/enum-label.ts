/** How an enum value reads: its label from the view's `valueLabels`, else the stored value unchanged (`co_signer`). */
export const enumLabel = (value: string, labels?: Record<string, string>) => labels?.[value] ?? value

/** An enum value as words in a sentence: its label, else the stored value with `_` as spaces and its first letter capitalised (`Co signer`). */
export const enumWords = (value: string, labels?: Record<string, string>) => {
  const label = labels?.[value]
  if (label !== undefined) return label
  const words = value.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
