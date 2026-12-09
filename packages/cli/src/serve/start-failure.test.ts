import { describe, expect, it } from 'vitest'
import { AppError } from '@protobase/server'
import { startFailure } from './start-failure'

const isAppFile = (file: string) => file.startsWith('/srv/app/')

describe('startFailure', () => {
  it('exits 78 with the message alone for what Protobase says the app must fix', () => {
    expect(startFailure(new AppError('PROTOBASE_JOBS must be true or false, not "on"'), isAppFile)).toEqual({ code: 78, text: 'error: PROTOBASE_JOBS must be true or false, not "on"\n' })
  })

  it("exits 78 with the stack for an error thrown in the app's code", () => {
    const stack = 'Error: the app broke\n    at /srv/app/protobase.config.js:2:7'
    expect(startFailure(Object.assign(new Error('the app broke'), { stack }), isAppFile)).toEqual({ code: 78, text: `error: the app broke\n${stack}\n` })
  })

  it('exits 1 with the stack for an error thrown anywhere else, or before a command named its bundle', () => {
    const stack = 'Error: The app is read-only while it is being updated\n    at write (/opt/protobase/protobase-serve.js:10:2)'
    const error = Object.assign(new Error('The app is read-only while it is being updated'), { stack })
    expect(startFailure(error, isAppFile)).toEqual({ code: 1, text: `error: The app is read-only while it is being updated\n${stack}\n` })
    expect(startFailure(Object.assign(new Error('the app broke'), { stack: 'Error: the app broke\n    at /srv/app/protobase.config.js:2:7' }), undefined).code).toBe(1)
    expect(startFailure('no error', isAppFile)).toEqual({ code: 1, text: 'error: no error\n' })
  })
})
