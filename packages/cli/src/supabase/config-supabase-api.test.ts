import { describe, expect, it } from 'vitest'
import { withSupabaseApi } from './config-supabase-api'

describe('withSupabaseApi', () => {
  it("turns the API on in the object the config exports, its function returns or defineConfig takes, listing rpc()'s functions", () => {
    expect(withSupabaseApi("export default { timezone: 'UTC' }\n", 'protobase.config.ts', ['add', 'todo_count'])).toBe("export default { timezone: 'UTC', supabaseApi: { rpc: ['add', 'todo_count'] } }\n")
    expect(withSupabaseApi('export default defineConfig(({ env }) => ({ name: env.NAME }))\n', 'protobase.config.ts', [])).toBe('export default defineConfig(({ env }) => ({ name: env.NAME, supabaseApi: true }))\n')
    expect(withSupabaseApi('export default defineConfig({\n  auth: {},\n})\n', 'protobase.config.ts', ["it's"])).toBe("export default defineConfig({\n  auth: {},\n  supabaseApi: { rpc: ['it\\'s'] },\n})\n")
    expect(withSupabaseApi('export default {}\n', 'protobase.config.ts', ['two\nlines "quoted" \\'])).toBe("export default { supabaseApi: { rpc: ['two\\nlines \\\"quoted\\\" \\\\'] } }\n")
  })

  it('refuses a config it cannot see, or one that sets supabaseApi already', () => {
    const refusal = "protobase.config.ts must export a config object without `supabaseApi`, which the import sets to `supabaseApi: { rpc: ['add'] }`: remove it, then try again"
    expect(() => withSupabaseApi("import project from './project'\n\nexport default project\n", 'protobase.config.ts', ['add'])).toThrow(refusal)
    expect(() => withSupabaseApi('export default { supabaseApi: false }\n', 'protobase.config.ts', ['add'])).toThrow(refusal)
  })
})
