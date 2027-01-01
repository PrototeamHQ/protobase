import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Field } from './field'

describe('a field with its label hidden', () => {
  it('draws no label and no lone required mark, only its control and help', () => {
    const html = renderToStaticMarkup(
      <Field label="" labelHidden required help="Tick each detail you confirm.">
        <input type="checkbox" />
      </Field>,
    )
    expect(html).not.toContain('<label')
    expect(html).not.toContain('*')
    expect(html).toContain('Tick each detail you confirm.')
  })

  it('names its control to a screen reader by a label it does not show', () => {
    const html = renderToStaticMarkup(
      <Field label="Name" labelHidden labelForReaders required>
        <input type="text" />
      </Field>,
    )
    expect(html).toMatch(/<label for="[^"]+" class="sr-only">Name<\/label>/)
    expect(html).not.toContain('*')
  })

  it('still shows what someone else saved and the sign of a value that is not everywhere', () => {
    const conflict = { user: { name: 'Ben' }, ago: 'just now', theirValue: '7', onKeepMine: () => {}, onUseTheirs: () => {} }
    const html = renderToStaticMarkup(
      <Field label="Score" labelHidden required conflict={conflict} mark={<i>not sent</i>}>
        <input type="text" />
      </Field>,
    )
    expect(html).toMatch(/<button[^>]*aria-label="[^"]*Ben[^"]*"/)
    expect(html).toContain('<i>not sent</i>')
    expect(html).not.toContain('<label')
    expect(html).not.toContain('*')
  })
})
