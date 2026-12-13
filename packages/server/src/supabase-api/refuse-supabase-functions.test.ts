import { describe, expect, it } from 'vitest'
import { defineFunction } from '../functions/define-function'
import { refuseSupabaseFunctions } from './refuse-supabase-functions'

describe('refuseSupabaseFunctions', () => {
  it('lets functions without supabase: true through', () => {
    expect(() => refuseSupabaseFunctions({ hello: defineFunction({ public: true }, () => new Response('hi')) })).not.toThrow()
  })

  it('stops on functions with supabase: true, naming them and the setting', () => {
    const functions = { hello: defineFunction({ public: true, supabase: true }, () => new Response('hi')), other: defineFunction({ supabase: true }, () => new Response('hi')) }
    expect(() => refuseSupabaseFunctions(functions)).toThrow('The functions "hello", "other" have supabase: true, which answers at /api/sb/functions/v1, but the Supabase-compatible API is not enabled: set supabaseApi: true in protobase.config.ts, or drop supabase: true')
  })
})
