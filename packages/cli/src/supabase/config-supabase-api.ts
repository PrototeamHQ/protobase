import { supabaseApiKey } from '@protobase/server'
import { exportedConfigObject, withEntries } from './config-object'

// A single-quoted literal of any name, line breaks included: JSON's escapes, of which `\"` means `"` in single quotes too.
const quoted = (name: string) => `'${JSON.stringify(name).slice(1, -1).replaceAll("'", "\\'")}'`

/** The `supabaseApi` entry that serves the Supabase-compatible API, its `rpc()` calling `functions`. */
export const supabaseApiEntry = (functions: readonly string[]) => `${supabaseApiKey}: ${functions.length > 0 ? `{ rpc: [${functions.map(quoted).join(', ')}] }` : 'true'}`

/**
 * protobase.config.ts with the Supabase-compatible API on, so the imported app's supabase-js keeps working, and its
 * `rpc()` calling `functions`, those the Supabase project let `anon` or `authenticated` execute. Fails, naming what to
 * add, when the file exports no object the import can see or sets `supabaseApi` already.
 */
export const withSupabaseApi = (text: string, file: string, functions: readonly string[]) => {
  const entry = supabaseApiEntry(functions)
  const config = exportedConfigObject(text).object
  if (!config || config.getProperty(supabaseApiKey)) throw new Error(`${file} must export a config object without \`${supabaseApiKey}\`, which the import sets to \`${entry}\`: remove it, then try again`)
  return withEntries(text, config, [entry])
}
