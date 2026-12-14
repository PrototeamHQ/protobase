import type { TextFormat } from './inline-fields'

// The name or sign a code stands for, as a `TextField` with `format` writes it, through Intl in `locales`, else the
// reader's own. A code Intl does not take, such as one of the wrong length, is written as it is.

const country = (code: string, locales: string | string[] | undefined) => new Intl.DisplayNames(locales, { type: 'region' }).of(code) ?? code

const currencySign = (code: string, locales: string | string[] | undefined) =>
  new Intl.NumberFormat(locales, { style: 'currency', currency: code }).formatToParts(0).find((part) => part.type === 'currency')?.value ?? code

const formats: Record<TextFormat, (code: string, locales: string | string[] | undefined) => string> = { country, currencySign }

/** A code as `format` writes it: `country` a region code (ISO 3166) as its name, `currencySign` a currency code (ISO 4217) as its sign. */
export const codeText = (value: unknown, format: TextFormat, locales: string | string[] | undefined) => {
  const code = String(value)
  try {
    return formats[format](code, locales)
  } catch (error) {
    if (error instanceof RangeError) return code
    throw error
  }
}
