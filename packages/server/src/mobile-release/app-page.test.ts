import { describe, expect, it } from 'vitest'
import { apiOriginMetaOffset, appPageProblem } from './app-page'

const bytes = (text: string) => new TextEncoder().encode(text)
const offset = (text: string) => apiOriginMetaOffset(bytes(text))

describe('apiOriginMetaOffset', () => {
  it('is right after the head start tag, keeping its attributes', () => {
    expect(offset('<!doctype html>\n<html lang="en">\n  <head>\n<title>x</title>')).toBe('<!doctype html>\n<html lang="en">\n  <head>'.length)
    expect(offset('<!DOCTYPE HTML><HEAD id="app-head" data-config=\'on\' hidden data-x=a>')).toBe('<!DOCTYPE HTML><HEAD id="app-head" data-config=\'on\' hidden data-x=a>'.length)
    expect(offset('<!doctype html><html data-a="x>y"><head>')).toBe('<!doctype html><html data-a="x>y"><head>'.length)
  })

  it('is undefined for a page whose head start anything else could hide or move', () => {
    for (const page of [
      '<!-- x --><!doctype html><head>',
      '\uFEFF<!doctype html><head>',
      '<!doctype html><!-- <head> --><head>',
      '<!doctype html><html><!-- x --><head>',
      '<!doctype html><head a"><!--">',
      '<!doctype html><header>',
      '<!doctype html><title>x</title>',
      '<!doctype html><head',
      '<head></head>',
      '',
    ]) {
      expect(offset(page), page).toBeUndefined()
    }
  })

  it('counts bytes, whatever the page holds after its head start tag', () => {
    expect(apiOriginMetaOffset(new Uint8Array([...bytes('<!doctype html><head>'), 0xff, 0xc3]))).toBe(21)
  })
})

describe('appPageProblem', () => {
  it('says why the app could not name its API origin, and nothing for a page it can', () => {
    expect(appPageProblem(bytes('<!doctype html><head></head>'))).toBeUndefined()
    expect(appPageProblem(bytes('<head></head>'))).toContain('does not start with <!doctype html>')
  })
})
