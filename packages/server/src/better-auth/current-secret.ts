/** The app's secret as Better Auth holds it: the secret alone, or every version it rotated through. */
type SecretConfig = string | { keys: Map<number, string>; currentVersion: number }

/** The secret the app signs with now: the newest of the ones it rotated through. */
export const currentSecret = (config: SecretConfig) => {
  if (typeof config === 'string') return config
  const secret = config.keys.get(config.currentVersion)
  if (secret === undefined) throw new Error(`The app's secrets have no version ${config.currentVersion}, the one they sign with`)
  return secret
}
