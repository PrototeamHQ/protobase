import { Kysely, DummyDriver, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it } from 'vitest'
import { Action, Card, Dialog, Input, dialog, type ActionProps } from '@protobase/layout'
import { f, l, resource, view, type BlockElementModel, type FlowStep } from '@protobase/schema'
import { as, testAuthenticator } from '../../../test-support/server'
import { createAdmin } from './create-admin'
import { defineFunction } from './functions/define-function'

const objectives = resource('objectives').table('objectives').fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text() }).primaryKey((r) => r.id)
const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (d) => new PostgresIntrospector(d), createQueryCompiler: () => new PostgresQueryCompiler() } })
const answers = () => defineFunction({}, () => new Response('{}'))

// A record page whose block tree has an action of its own, `merge`, beside the actions of its view
const start = (props: Omit<ActionProps, 'name'>, steps: FlowStep[], ofView: FlowStep[] = [{ call: 'close', name: 'closed' }]) =>
  createAdmin({
    resources: [objectives],
    views: [
      view<typeof objectives>('objectives')
        .actions((a) => [a.flow(ofView.some((step) => 'call' in step && step.name === 'closed') ? 'close' : 'merge', { label: 'Close', steps: ofView })])
        .layout((r) => [
          l.section('Objective', [r.title]),
          l.blocks(Card({ children: Action({ name: 'merge', ...props }) }) as unknown as BlockElementModel, { actions: (a) => [a.flow('merge', { label: 'Merge and promote', steps })] }),
        ]),
    ],
    dialogs: [dialog('ask', Dialog({ title: 'Ask', children: Input({ name: 'reason', label: 'Reason' }) }))],
    functions: { merge: answers(), close: answers() },
    db,
    authenticate: testAuthenticator,
  })

const merge = { call: 'merge', name: 'merge', body: { objective: '{{id}}' } }
const ran = [{ when: '@data.merge.merged', text: 'Merged #{{@data.merge.number}}: promoting {{title}} now.' }, { text: 'Not merged: the pull request waits for its checks.' }]

describe("a record page's block action that reads its own answers", () => {
  it('starts, and is served with its lines', async () => {
    const meta = await start({ ran }, [merge]).request('/api/meta', { headers: as(1, 'admin') })
    expect(JSON.stringify(await meta.json())).toContain('Merged #{{@data.merge.number}}: promoting {{title}} now.')
  })

  it('reads the inputs of the dialogs it opens', () => {
    expect(() => start({ submitDisabled: "@form.reason = ''" }, [{ dialog: 'ask' }, merge])).not.toThrow()
  })

  it("reads its own calls, not those of the view's action of the same name", () => {
    expect(() => start({ ran }, [merge], [{ call: 'close', name: 'other' }])).not.toThrow()
    expect(() => start({ ran: '{{@data.other.number}}' }, [merge], [{ call: 'close', name: 'other' }])).toThrow('other')
  })

  it('is refused for a call or an input it does not have', () => {
    expect(() => start({ ran: '{{@data.nope.number}}' }, [merge])).toThrow('nope')
    expect(() => start({ submitDisabled: "@form.nope = 'x'" }, [{ dialog: 'ask' }, merge])).toThrow('action "merge" asks no input "nope"')
  })
})
