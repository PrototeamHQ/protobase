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
})
