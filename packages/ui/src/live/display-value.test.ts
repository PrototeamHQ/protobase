import { describe, expect, it } from 'vitest'
import type { FieldModel } from '@protobase/schema'
import { displayValue, valueTitle } from './display-value'

const field = (type: FieldModel['type']) => ({ name: 'x', column: 'x', type, nullable: false, readOnly: false, filterable: false, sortable: false, aliases: [] }) as FieldModel

describe('displayValue', () => {
  it('uses the currency for the sign and default decimals, keeping the suffix', () => {
    const amount = field('decimal')
    expect(displayValue(amount, '-4.13', { currency: 'EUR', prefix: '€' })).toBe('-€4.13')
    expect(displayValue(amount, '1234.5', { currency: 'USD', suffix: ' per unit' })).toBe('US$1,234.50 per unit')
    expect(displayValue(amount, 0, { currency: 'EUR', decimals: 0 })).toBe('€0')
    expect(displayValue(amount, '1.234', { currency: 'EUR', decimals: 3 })).toBe('€1.234')
    expect(displayValue(amount, null, { currency: 'EUR' })).toBe('—')
  })
  it('formats money with prefix and decimals', () => {
    expect(displayValue(field('decimal'), '1234.5', { prefix: '€', decimals: 2 })).toBe('€1,234.50')
  })
  it('puts the prefix before and the suffix after a whole or decimal number', () => {
    expect(displayValue(field('integer'), 120, { suffix: ' m²' })).toBe('120 m²')
    expect(displayValue(field('bigint'), '9007199254740993', { prefix: '#' })).toBe('#9007199254740993')
    expect(displayValue(field('decimal'), '1250', { prefix: '€', suffix: ' a month', decimals: 0 })).toBe('€1,250 a month')
    expect(displayValue(field('integer'), null, { suffix: ' m²' })).toBe('—')
  })
  it('formats percentages, booleans and enums', () => {
    expect(displayValue(field('decimal'), '5.00', { format: 'percent' })).toBe('5%')
    expect(displayValue(field('boolean'), true)).toBe('Yes')
    expect(displayValue(field('enum'), 'shipped')).toBe('shipped')
  })
  it('shows a size in bytes in its binary unit, the exact count on hover', () => {
    expect(displayValue(field('bigint'), '1610612736', { format: 'bytes' })).toBe('1.5 GiB')
    expect(displayValue(field('integer'), 512, { format: 'bytes' })).toBe('512 bytes')
    expect(valueTitle(field('bigint'), '1610612736', undefined, { format: 'bytes' })).toBe('1,610,612,736 bytes')
  })
  it('shows a size in bytes in decimal units with decimal-bytes, the exact count on hover', () => {
    expect(displayValue(field('bigint'), '1500000000', { format: 'decimal-bytes' })).toBe('1.5 GB')
    expect(valueTitle(field('integer'), 1500, undefined, { format: 'decimal-bytes' })).toBe('1,500 bytes')
  })
  it('shows milliseconds in seconds after the prefix with the seconds format', () => {
    expect(displayValue(field('integer'), 125_000, { format: 'seconds', prefix: 'Saving paused for ' })).toBe('Saving paused for 125.0 s')
    expect(displayValue(field('text'), '125000', { format: 'seconds' })).toBe('125000')
  })
  it("shows a boolean the view shows as an icon as the icon's label while true, and as empty while false", () => {
    expect(displayValue(field('boolean'), true, { format: 'icon', icon: 'circle-help', iconLabel: 'Not shaped yet' })).toBe('Not shaped yet')
    expect(displayValue(field('boolean'), false, { format: 'icon', icon: 'circle-help', iconLabel: 'Not shaped yet' })).toBe('—')
  })
  it("shows an enum value by the view's label, else as stored", () => {
    expect(displayValue(field('enum'), 'ideal', { valueLabels: { ideal: 'iDEAL' } })).toBe('iDEAL')
    expect(displayValue(field('enum'), 'bank_transfer', { valueLabels: { ideal: 'iDEAL' } })).toBe('bank_transfer')
  })
  it("formats times on the viewer's clock, dates as they are, and shows a dash for nothing", () => {
    expect(displayValue(field('timestamp'), '2026-10-06T09:41:00.000Z', {}, 'UTC')).toBe('6 Oct 2026, 09:41')
    expect(displayValue(field('timestamp'), '2026-10-06T22:41:00.000Z', {}, 'Europe/Amsterdam')).toBe('7 Oct 2026, 00:41')
    expect(displayValue(field('date'), '2026-10-06', {}, 'America/New_York')).toBe('6 Oct 2026')
    expect(displayValue(field('text'), null)).toBe('—')
  })
  it('shows a relative timestamp as how long ago or to come', () => {
    const now = Date.parse('2026-10-06T10:00:00.000Z')
    const relative = { format: 'relative' } as const
    expect(displayValue(field('timestamp'), '2026-10-06T09:55:00.000Z', relative, 'UTC', now)).toBe('5 minutes ago')
    expect(displayValue(field('timestamp'), '2026-10-06T12:00:00.000Z', relative, 'UTC', now)).toBe('in 2 hours')
    expect(displayValue(field('timestamp'), '2026-10-06T09:59:50.000Z', relative, 'UTC', now)).toBe('just now')
    expect(displayValue(field('date'), '2026-10-06', relative, 'UTC', now)).toBe('6 Oct 2026')
  })
  it('gives a relative timestamp its exact time on hover', () => {
    expect(valueTitle(field('timestamp'), '2026-10-06T09:41:00.000Z', 'UTC', { format: 'relative' })).toBe('6 Oct 2026, 09:41')
  })
  it('labels a timestamp with the zone it is shown in, and nothing else', () => {
    expect(valueTitle(field('timestamp'), '2026-10-06T09:41:00.000Z', 'Europe/Amsterdam')).toBe('Shown in Europe/Amsterdam (GMT+2)')
    expect(valueTitle(field('timestamp'), '2026-10-06T09:41:00.000Z', 'UTC')).toBe('Shown in UTC')
    expect(valueTitle(field('date'), '2026-10-06', 'Europe/Amsterdam')).toBeUndefined()
  })
})
