// The value the examples' and presets' .env.example hold, which anyone who has read one knows.
const placeholder = /^change-?me/i

const placeholderMessage = 'PROTOBASE_SECRET is still the placeholder from .env.example, which signs session cookies anyone can forge; set it to the output of `openssl rand -base64 32`'

/** Minimum byte length of an app secret that `protobase serve` will start with. */
export const minSecretBytes = 32

/**
 * A warning when PROTOBASE_SECRET is still the placeholder of .env.example: whoever knows it can sign session
 * cookies for the app. Undefined otherwise.
 */
export const placeholderSecretWarning = (env: NodeJS.ProcessEnv) =>
  env.PROTOBASE_SECRET && placeholder.test(env.PROTOBASE_SECRET.trim()) ? placeholderMessage : undefined

/**
 * Why `protobase serve` refuses to start with `secret`: it is still the `.env.example` placeholder, or shorter than
 * `minSecretBytes` bytes. Undefined when it is strong enough.
 */
export const weakSecretReason = (secret: string): string | undefined => {
  const value = secret.trim()
  if (placeholder.test(value)) return placeholderMessage
  if (Buffer.byteLength(value, 'utf8') < minSecretBytes) {
    return `PROTOBASE_SECRET must be at least ${minSecretBytes} bytes; set it to the output of \`openssl rand -base64 32\``
  }
  return
}
