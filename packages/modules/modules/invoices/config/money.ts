/** What the invoice's views know of its money: the currency the app fixes, when every invoice is in one. */
export type InvoiceMoney = { currency?: string }

const signOf = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find(({ type }) => type === 'currency')!.value

type Amount<Field> = { prefix(text: string): Field; currency(code: string): Field; decimals(digits: number): Field }

/** Shows an amount with the sign of the app's currency, or as a plain number when each invoice names its own. */
export const amountIn = ({ currency }: InvoiceMoney) => <Field extends Amount<Field>>(field: Field) =>
  currency === undefined ? field.decimals(2) : field.prefix(signOf(currency)).currency(currency).decimals(2)
