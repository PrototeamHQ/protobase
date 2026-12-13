import { createElement as h } from 'react'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineEmail } from '../src/index'
import { smtpMailer } from '../src/mail/smtp-mailer'
import { startFakeRelay } from './support/fake-relay'

type Receipt = { number: string; total: string }

// A PDF's bytes as a renderer gives them: binary, every byte value among them
const receiptPdf = new Uint8Array([...new TextEncoder().encode('%PDF-1.3\n%'), ...Array.from({ length: 256 }, (_, byte) => byte)])
const receiptEmail = defineEmail({ name: 'receipt', subject: ({ number }: Receipt) => `Receipt ${number}`, component: ({ number }: Receipt) => h('p', null, `Receipt ${number} is attached.`) })

// The bytes of the message's part of `contentType`, from its base64 body.
const partBytes = (raw: string, contentType: string) => {
  const start = raw.indexOf(`Content-Type: ${contentType}`)
  const body = raw.indexOf('\r\n\r\n', start) + 4
  return new Uint8Array(Buffer.from(raw.slice(body, raw.indexOf('\r\n--', body)), 'base64'))
}

describe('a PDF file as an email attachment', () => {
  let relay: Awaited<ReturnType<typeof startFakeRelay>>
  beforeAll(async () => void (relay = await startFakeRelay()))
  afterAll(() => relay.close())

  it('arrives over SMTP as the bytes it was given', async () => {
    const data = { number: 'R-7', total: '€ 24.50' }
    const pdf = receiptPdf
    const mailer = smtpMailer({ smtpUrl: relay.smtpUrl, from: 'noreply@shop.example.com' })
    await receiptEmail.send('ada@example.com', data, mailer, { attachments: [{ filename: 'receipt-R-7.pdf', content: pdf, contentType: 'application/pdf' }] })

    const { raw } = await relay.next()
    expect(raw).toContain('Content-Disposition: attachment; filename=receipt-R-7.pdf')
    const attached = partBytes(raw, 'application/pdf')
    expect(attached).toEqual(pdf)
  })
})
