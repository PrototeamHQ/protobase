import { expect, it } from 'vitest'
import { settingsStoreNames } from '../store/offline/settings-names'
import { logoutJobsInput, sessionLogouts } from './session-logouts'

it('quotes the logout function body independently of the configured table and column names', () => {
  const store = settingsStoreNames({ openIdProvider: true, tables: { session_audience: { name: 'origins$$', columns: { audience: "site's name" } } } })
  const { names, resources } = logoutJobsInput(store)
  const sql = sessionLogouts.sql(names, resources.session_logouts!.session!.input)
  expect(sql).toContain(`returns trigger language plpgsql as '\ndeclare`)
  expect(sql).toContain(`select a."site''s name" as origin`)
  expect(sql).toContain('from "auth"."origins$$" a')
  expect(sql).toContain(`end\n';\ndrop trigger`)
})
