import type { JsonValue } from '@protobase/schema'
import type { ServerPlugin } from './server-plugin'

/** A plugin's settings, parsed by its schema; settings its schema refuses, or any for a plugin without one, stop startup. */
export const pluginSettings = (plugin: ServerPlugin<any>, settings: Record<string, JsonValue> | undefined, label: string): unknown => {
  if (!plugin.settings) {
    if (settings !== undefined && Object.keys(settings).length > 0) throw new Error(`${label} takes no settings, but is given ${Object.keys(settings).join(', ')}`)
    return {}
  }
  const parsed = plugin.settings.safeParse(settings ?? {})
  if (parsed.success) return parsed.data
  const problems = parsed.error.issues.map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : 'settings'}: ${issue.message}`)
  throw new Error(`${label} is given settings it refuses:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
