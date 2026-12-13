import type { BetterAuthDBSchema } from '@better-auth/core/db'
import type { DBAdapter } from 'better-auth'
import { describe, expect, it } from 'vitest'
import { boundJoins } from './bounded-joins'

// The tables the organization plugin reads, as Better Auth describes them, the user's under another table name.
const tables = {
  user: { modelName: 'users', fields: { email: { type: 'string' } } },
  account: { modelName: 'account', fields: { userId: { type: 'string', references: { model: 'users', field: 'id' } } } },
  organization: { modelName: 'organization', fields: { name: { type: 'string' } } },
  member: { modelName: 'member', fields: { userId: { type: 'string', references: { model: 'user', field: 'id' } }, organizationId: { type: 'string', references: { model: 'organization', field: 'id' } } } },
  invitation: { modelName: 'invitation', fields: { organizationId: { type: 'string', references: { model: 'organization', field: 'id' } } } },
} as unknown as BetterAuthDBSchema

// An adapter that records the reads it is asked, and answers each with a row or rows of its model.
const recording = () => {
  const calls: unknown[] = []
  const adapter = {
    findOne: async (data: { model: string }) => {
      calls.push({ findOne: data })
      return { id: `${data.model}-1`, organizationId: data.model === 'member' ? 'organization-1' : undefined }
    },
    findMany: async (data: { model: string }) => {
      calls.push({ findMany: data })
      return [{ id: `${data.model}-1` }]
    },
  } as unknown as DBAdapter
  return { calls, adapter: boundJoins(adapter, tables) }
}

describe('boundJoins', () => {
  it("reads an organization's members and invitations each on their own, limited, instead of one statement with every pair", async () => {
    const { calls, adapter } = recording()
    const where = [{ field: 'id', value: 'organization-1' }]
    const found = await adapter.findOne({ model: 'organization', where, join: { invitation: true, member: { limit: 5 } } })
    expect(found).toEqual({ id: 'organization-1', invitation: [{ id: 'invitation-1' }], member: [{ id: 'member-1' }] })
    expect(calls).toEqual([
      { findOne: { model: 'organization', where, select: undefined } },
      { findMany: { model: 'invitation', where: [{ field: 'organizationId', value: 'organization-1' }], limit: 100 } },
      { findMany: { model: 'member', where: [{ field: 'organizationId', value: 'organization-1' }], limit: 5 } },
    ])
  })

  it('joins in one statement what cannot fan out: one to one, or a single user’s rows', async () => {
    const { calls, adapter } = recording()
    const where = [{ field: 'id', value: 'x' }]
    await adapter.findOne({ model: 'member', where, join: { user: true } })
    await adapter.findMany({ model: 'member', where, join: { organization: true } })
    await adapter.findOne({ model: 'users', where, join: { account: true } })
    expect(calls).toEqual([
      { findOne: { model: 'member', where, join: { user: true } } },
      { findMany: { model: 'member', where, join: { organization: true } } },
      { findOne: { model: 'users', where, join: { account: true } } },
    ])
  })

  it('reads a list one row at a time when it joins a relation that fans out, and keeps the field it joins on selected', async () => {
    const { calls, adapter } = recording()
    const rows = await adapter.findMany({ model: 'organization', where: [], select: ['name'], join: { member: true } })
    expect(rows).toEqual([{ id: 'organization-1', member: [{ id: 'member-1' }] }])
    expect(calls).toEqual([
      { findMany: { model: 'organization', where: [], select: ['name', 'id'] } },
      { findMany: { model: 'member', where: [{ field: 'organizationId', value: 'organization-1' }], limit: 100 } },
    ])
  })
})
