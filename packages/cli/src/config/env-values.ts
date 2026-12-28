// A config can read a value where it runs. The fallback is used if the variable is unset or empty.
type EnvValue = { $env: string; default?: unknown; split?: string }

export const envValue = ({ $env, default: fallback, split }: EnvValue, env: Record<string, string | undefined>) => {
  const text = Object.hasOwn(env, $env) ? env[$env]?.trim() : undefined
  if (!text) return { value: fallback, fromEnv: false }
  return { value: split === undefined ? text : text.split(split).map((part) => part.trim()).filter(Boolean), fromEnv: true }
}
