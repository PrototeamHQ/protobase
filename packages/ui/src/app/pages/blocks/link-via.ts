/**
 * Where a link's call on the side sends the person: its answer's `url`, an `https:` URL or a path on the app's origin;
 * nothing for any other answer, so the link goes where it leads by itself.
 */
export const answeredUrl = (answer: unknown) => {
  const url = typeof answer === 'object' && answer !== null ? (answer as { url?: unknown }).url : undefined
  if (typeof url !== 'string') return
  return /^https:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//')) ? url : undefined
}
