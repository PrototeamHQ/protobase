import { describe, expect, it } from 'vitest'
import { supabaseApiSettings } from './supabase-api-settings'

describe('supabaseApiSettings', () => {
  it('is off unless the option turns it on', () => {
    expect(supabaseApiSettings(undefined)).toBeUndefined()
    expect(supabaseApiSettings(false)).toBeUndefined()
  })

  it('lets rpc() call no function with true, and the functions named with rpc', () => {
    expect(supabaseApiSettings(true)).toEqual({ rpc: new Set() })
    expect(supabaseApiSettings({})).toEqual({ rpc: new Set() })
    expect(supabaseApiSettings({ rpc: ['add', 'todo_count', 'add'] })).toEqual({ rpc: new Set(['add', 'todo_count']) })
  })

  it('stops on a name that is not one', () => {
    expect(() => supabaseApiSettings({ rpc: ['add', ' ', 'public.add '] })).toThrow('supabaseApi.rpc names functions of the public schema by name; these are not one: " ", "public.add "')
  })
})
