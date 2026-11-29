import { runInNewContext } from 'node:vm'
import { CompiledQuery, type DatabaseConnection } from 'kysely'
import { describe, expect, it } from 'vitest'
import { sendBatch } from './pipelined-batch'

// A connection that records what it was sent and answers only when `answer` is called, with `failing` failing.
const heldConnection = (failing: (text: string) => Error | undefined = () => undefined) => {
  const sent: { sql: string; parameters: readonly unknown[] }[] = []
  const pending: (() => void)[] = []
  const connection: DatabaseConnection = {
    executeQuery: (query) => {
      sent.push({ sql: query.sql, parameters: query.parameters })
      return new Promise((resolve, reject) =>
        pending.push(() => {
          const error = failing(query.sql)
          if (error) reject(error)
          else resolve({ rows: [{ sql: query.sql }] as never[] })
        }),
      )
    },
    streamQuery: () => {
      throw new Error('not used')
    },
  }
  const answer = () => pending.splice(0).forEach((reply) => reply())
  return { connection, sent, answer }
}

const aborted = Object.assign(new Error('current transaction is aborted, commands ignored until end of transaction block'), { code: '25P02' })

describe('sendBatch', () => {
  it('sends the begin, the settings, every query and the commit before any answer comes back', async () => {
    const { connection, sent, answer } = heldConnection()
    const done = sendBatch(connection, { readOnly: true, timeoutMs: 1500, settings: { role: 'authenticated' } }, [CompiledQuery.raw('select 1'), CompiledQuery.raw('select 2')])
    expect(sent).toEqual([
      { sql: 'start transaction read only', parameters: [] },
      { sql: 'select set_config($1, $2, true), set_config($3, $4, true)', parameters: ['statement_timeout', '1500', 'role', 'authenticated'] },
      { sql: 'select 1', parameters: [] },
      { sql: 'select 2', parameters: [] },
      { sql: 'commit', parameters: [] },
    ])
    answer()
    expect((await done).map((result) => result.rows)).toEqual([[{ sql: 'select 1' }], [{ sql: 'select 2' }]])
  })

  it('opens a writing transaction with plain begin, and sends no settings when it has none', async () => {
    const { connection, sent, answer } = heldConnection()
    const done = sendBatch(connection, { readOnly: false }, [CompiledQuery.raw('delete from t')])
    answer()
    await done
    expect(sent.map((one) => one.sql)).toEqual(['begin', 'delete from t', 'commit'])
  })

  it('fails with the error that aborted the transaction, not the refusals behind it', async () => {
    const unique = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' })
    const { connection, answer } = heldConnection((text) => (text === 'insert' ? unique : text === 'select 2' ? aborted : undefined))
    const done = sendBatch(connection, { readOnly: false }, [CompiledQuery.raw('insert'), CompiledQuery.raw('select 2')])
    answer()
    await expect(done).rejects.toBe(unique)
  })

  it('sends a JSON parameter as its text, and nothing when one cannot be encoded', async () => {
    const { connection, sent, answer } = heldConnection()
    const done = sendBatch(connection, { readOnly: false }, [CompiledQuery.raw('insert $1', [{ a: [1] }])])
    answer()
    await done
    expect(sent[1]).toEqual({ sql: 'insert $1', parameters: ['{"a":[1]}'] })

    const circular: Record<string, unknown> = {}
    circular.self = circular
    const refused = heldConnection()
    await expect(sendBatch(refused.connection, { readOnly: false }, [CompiledQuery.raw('insert 1'), CompiledQuery.raw('insert $1', [[circular]])])).rejects.toThrow(TypeError)
    expect(refused.sent).toEqual([])
  })

  it('sends a typed array as a buffer over its bytes, and nothing when its bytes are gone', async () => {
    const { connection, sent, answer } = heldConnection()
    const done = sendBatch(connection, { readOnly: false }, [CompiledQuery.raw('insert $1, $2', [new Uint8Array([1, 2]), [new Uint16Array([3])]])])
    answer()
    await done
    expect(sent[1]?.parameters).toEqual([Buffer.from([1, 2]), [Buffer.from(new Uint16Array([3]).buffer)]])

    const transferred = new Uint8Array([1, 2])
    structuredClone(transferred, { transfer: [transferred.buffer] })
    const refused = heldConnection()
    await expect(sendBatch(refused.connection, { readOnly: false }, [CompiledQuery.raw('insert 1'), CompiledQuery.raw('insert $1', [transferred])])).rejects.toThrow(TypeError)
    expect(refused.sent).toEqual([])
  })

  it('sends plain values the driver converts without running their code, and nothing when their code fails', async () => {
    const overridden = Object.assign(new Date(0), {
      getTime: () => {
        throw new Error('no time')
      },
    })
    const { connection, sent, answer } = heldConnection()
    const done = sendBatch(connection, { readOnly: false }, [CompiledQuery.raw('insert $1, $2, $3, $4', [overridden, [overridden], 1.5, null])])
    answer()
    await done
    const [date, [inArray], number, none] = sent[1]?.parameters as [Date, Date[], unknown, unknown]
    for (const one of [date, inArray!]) {
      expect(one).toEqual(new Date(0))
      expect(Object.hasOwn(one, 'getTime')).toBe(false)
    }
    expect([number, none]).toEqual(['1.5', null])

    const otherRealm = heldConnection()
    const sentOtherRealm = sendBatch(otherRealm.connection, { readOnly: false }, [CompiledQuery.raw('insert $1', [runInNewContext('new Date(0)')])])
    otherRealm.answer()
    await sentOtherRealm
    expect(otherRealm.sent[1]?.parameters[0]).toBeInstanceOf(Date)

    const failing = {
      toJSON: () => {
        throw new Error('no JSON')
      },
    }
    const refused = heldConnection()
    await expect(sendBatch(refused.connection, { readOnly: false }, [CompiledQuery.raw('insert 1'), CompiledQuery.raw('insert $1', [failing])])).rejects.toThrow('no JSON')
    expect(refused.sent).toEqual([])
  })

  it('refuses a parameter with its own toPostgres encoding, sending nothing', async () => {
    const own = { toPostgres: () => 'encoded' }
    for (const parameter of [own, [own]]) {
      const { connection, sent } = heldConnection()
      await expect(sendBatch(connection, { readOnly: false }, [CompiledQuery.raw('insert 1'), CompiledQuery.raw('insert $1', [parameter])])).rejects.toThrow('toPostgres')
      expect(sent).toEqual([])
    }
  })
})
