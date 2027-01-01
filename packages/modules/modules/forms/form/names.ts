const words = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) ?? []

/** The address of a form from its name: "CO reading" gives `co-reading`. */
export const slugOf = (name: string) => words(name).join('-').slice(0, 60).replace(/-$/, '')

// The names a record of answers keeps for itself
const reserved = ['id', 'etag', 'permissions']

/** The key of a question from its label, unlike the `taken` ones: "CO (ppm)" gives `co_ppm`, and a second one `co_ppm_2`. */
export const questionKey = (label: string, taken: readonly string[]) => {
  const plain = words(label).join('_').slice(0, 50).replace(/_$/, '')
  const base = /^[a-z]/.test(plain) ? plain : `question${plain && `_${plain}`}`
  const used = new Set([...taken, ...reserved])
  let key = base
  for (let count = 2; used.has(key); count += 1) key = `${base}_${count}`
  return key
}
