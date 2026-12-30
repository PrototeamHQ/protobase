import { ts } from 'ts-morph'
import { typesPreset } from './types-package'

type Tsconfig = { extends?: string | string[]; compilerOptions?: Record<string, unknown>; [key: string]: unknown }

const isGenerated = (base: string) => /^(\.\/)?\.protobase\/tsconfig(\.json)?$/.test(base)

// Case and the ways to write a path from the project's folder make no difference to TypeScript.
const normal = (value: unknown) => JSON.stringify(value)?.toLowerCase().replaceAll(/"(\$\{configdir\}\/|\.\/)/g, '"').replaceAll('/"', '"')

const differing = (own: Record<string, unknown>, preset: Record<string, unknown>) => Object.keys(own).filter((key) => normal(own[key]) !== normal(preset[key]))

const read = (file: string, text: string) => {
  const { config, error } = ts.parseConfigFileTextToJson(file, text)
  if (error) throw new Error(`${file} is not JSON: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`)
  return config as Tsconfig
}

// Only the value of `extends` changes, so the comments and layout of the rest stay.
const withExtends = (file: string, text: string, value: string) => {
  const source = ts.parseJsonText(file, text)
  const root = source.statements[0]!.expression as ts.ObjectLiteralExpression
  const own = root.properties.find((property) => ts.isPropertyAssignment(property) && ts.isStringLiteral(property.name) && property.name.text === 'extends') as ts.PropertyAssignment | undefined
  if (own) return text.slice(0, own.initializer.getStart(source)) + value + text.slice(own.initializer.end)
  const start = root.getStart(source) + 1
  return `${text.slice(0, start)}\n  "extends": ${value},${text.slice(start)}`
}

/**
 * The text of a tsconfig.json that extends the one of @protobase/types in place of what `protobase types` writes: that
 * line alone, or with everything else of `text` when it sets something the preset does not, named in `kept`.
 */
export const typesTsconfig = (file: string, text = '{}') => {
  const { extends: base = [], compilerOptions = {}, ...rest } = read(file, text)
  const bases = [base].flat()
  if (bases.includes(typesPreset.id) && !bases.some(isGenerated)) return { text, kept: [] }

  const others = bases.filter((other) => other !== typesPreset.id && !isGenerated(other))
  const kept = [
    ...others.map((other) => `extends ${other}`),
    ...differing(compilerOptions, typesPreset.compilerOptions).map((key) => `compilerOptions.${key}`),
    ...differing(rest, typesPreset),
  ]
  if (kept.length === 0) return { text: `${JSON.stringify({ extends: typesPreset.id }, null, 2)}\n`, kept }
  // A later base wins, so the project's own bases come after the preset.
  return { text: withExtends(file, text, JSON.stringify(others.length > 0 ? [typesPreset.id, ...others] : typesPreset.id)), kept }
}
