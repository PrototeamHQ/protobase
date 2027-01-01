/**
 * The code as its label prints it. A UPC-A code is an EAN-13 code that starts with 0, and a reader may give either: the
 * label prints the twelve digits without it, so those are what every device gives.
 */
export const printedCode = ({ format, rawValue }: { format: string; rawValue: string }) => ((format === 'ean_13' || format === 'upc_a') && /^0\d{12}$/.test(rawValue) ? rawValue.slice(1) : rawValue)
