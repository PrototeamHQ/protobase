import { describe, expect, it } from 'vitest'
import { checkAppPage } from './app-page'

const bytes = (text: string) => new TextEncoder().encode(text)

describe('checkAppPage', () => {
  it('passes a page that starts with <!doctype html>, in any case', () => {
    expect(() => checkAppPage(bytes('<!doctype html><html><head><title>x</title></head></html>'))).not.toThrow()
    expect(() => checkAppPage(bytes('<!DOCTYPE HTML>\n<title>x</title>'))).not.toThrow()
  })

  it('fails a page with anything in front of it, or without it', () => {
    for (const page of ['<!-- x --><!doctype html><head></head>', ' <!doctype html>', '\uFEFF<!doctype html>', '<head></head>', '<!doctype htm', '']) {
      expect(() => checkAppPage(bytes(page)), page).toThrow('does not start with <!doctype html>')
    }
  })
})
