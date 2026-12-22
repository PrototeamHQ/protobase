import { describe, expect, it } from 'vitest'
import { Action, Link } from '../blocks'
import { Banner } from '../banner'
import { CodeBlock, CopyButton } from '../copy-blocks'
import { Text } from '../elements'
import { Menu } from '../menu'
import { renderText } from './render-text'

const record = { sample: 'id,title\n1,```Roof```\n', number: 'INV-7', empty: '' }

describe('the content blocks as text', () => {
  it('fences a code block, its fence longer than any run of backticks in it', () => {
    expect(renderText(CodeBlock({ source: 'sample' }), { record })).toBe('````\nid,title\n1,```Roof```\n````')
    expect(renderText(CodeBlock({ source: 'empty', emptyText: 'No data' }), { record })).toBe('No data')
    expect(renderText(CodeBlock({ source: 'sample' }))).toBe('')
  })

  it('reads a copy button as what it copies, and its label where the text has no record', () => {
    expect(renderText(CopyButton({ source: 'number' }), { record })).toBe('`INV-7`')
    expect(renderText(CopyButton({ value: 'Invoice {{number}}' }), { record })).toBe('`Invoice INV-7`')
    expect(renderText(CopyButton({ source: 'number', label: 'Copy number' }))).toBe('Copy number')
  })

  it('reads a menu as its label over its items', () => {
    const menu = Menu({ label: 'Connect', children: [Link({ href: 'https://example.com/docs', children: 'Docs' }), Action({ name: 'send', label: 'Send' })] })
    expect(renderText(menu)).toBe('**Connect**\n\n- [Docs](https://example.com/docs)\n- Send')
  })

  it('quotes a banner under its title, and an address notice not at all', () => {
    const banner = Banner({ title: 'Test payments', children: [Text({ children: 'No card is charged.' })] })
    expect(renderText(banner)).toBe('> **Test payments**\n>\n> No card is charged.')
    const notice = Banner({ param: 'checkout', value: 'done', children: Text({ children: 'Thanks' }) })
    expect(renderText(notice, { params: { checkout: 'done' } })).toBe('')
  })
})
