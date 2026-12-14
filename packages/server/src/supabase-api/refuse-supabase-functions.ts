import type { ApiFunction } from '../functions/define-function'
import { supabaseApiKey } from './supabase-api-settings'

/**
 * Stops startup when a function has `supabase: true` while the Supabase-compatible API is off, since nothing would
 * answer for it at `/api/sb/functions/v1`.
 */
export const refuseSupabaseFunctions = (functions: Record<string, ApiFunction>) => {
  const names = Object.entries(functions).filter(([, fn]) => fn.options.supabase === true).map(([name]) => name)
  if (names.length === 0) return
  throw new Error(`The functions ${names.map((name) => `"${name}"`).join(', ')} have supabase: true, which answers at /api/sb/functions/v1, but the Supabase-compatible API is not enabled: set ${supabaseApiKey}: true in protobase.config.ts, or drop supabase: true`)
}
