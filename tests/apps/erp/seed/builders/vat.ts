/** The standard VAT rate of each country the ERP sells in. */
export const vatRates = { NL: 21, DE: 19, GB: 20 } as const

/** A document's totals from the sum of its lines, as the modules' triggers work them out. */
export const withVat = (subtotalCents: number, country: keyof typeof vatRates) => {
  const vatRate = vatRates[country]
  const vatCents = Math.round((subtotalCents * vatRate) / 100)
  return { vatRate, subtotalCents, vatCents, totalCents: subtotalCents + vatCents }
}
