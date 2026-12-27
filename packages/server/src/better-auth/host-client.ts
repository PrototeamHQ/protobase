// Reserved by the OAuth client policy, separate from device:, personal-access-token: and anonymous host-token: ids.
export const hostClientPrefix = 'host-client:'
const maxNameLength = 100

const validName = (name: string) => name.length > 0 && name.length <= maxNameLength && name.trim() === name && !/[\x00-\x1f\x7f]/.test(name)

export const hostClientId = (name: string) => {
  const trimmed = name.trim()
  if (!validName(trimmed)) throw new Error(`A token client name needs 1 to ${maxNameLength} characters without control characters`)
  return hostClientPrefix + trimmed
}

export const isHostClientId = (id: unknown) => typeof id === 'string' && id.startsWith(hostClientPrefix) && validName(id.slice(hostClientPrefix.length))
