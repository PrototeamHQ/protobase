import { cachedFormat } from './intl-cache'

const formatterFor = (currency: string, decimals: number | undefined) =>
  cachedFormat(`money:${currency}:${decimals ?? ''}`, (tag) => new Intl.NumberFormat(tag, { style: 'currency', currency, ...(decimals !== undefined && { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) }))

// Stored amounts and chart measures are in currency units. Grid cells pass cents.
export const formatAmount = (value: number, currency: string, decimals?: number, suffix = '') => formatterFor(currency, decimals).format(value) + suffix

/** An amount in cents in the currency, with its usual decimals or `decimals` of them. */
export const formatMoney = (cents: number, currency: string, decimals?: number) => formatAmount(cents / 100, currency, decimals)
