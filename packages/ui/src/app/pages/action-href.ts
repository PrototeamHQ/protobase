/**
 * Opens a link's target: an `https:` or `http:` page in a new tab that gets neither the app's window nor its address,
 * anything else (`mailto:`) in place. A link without a target does nothing.
 */
export const openLink = (target: string | undefined) => {
  if (target === undefined) return
  if (/^https?:/i.test(target)) window.open(target, '_blank', 'noopener,noreferrer')
  else window.location.assign(target)
}
