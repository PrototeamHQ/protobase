import { createInterface } from 'node:readline/promises'

type Input = NodeJS.ReadableStream & { isTTY?: boolean }

const ask = async (question: string, input: Input, output: NodeJS.WritableStream) => {
  const rl = createInterface({ input, output })
  try {
    return await rl.question(question)
  } finally {
    rl.close()
  }
}

export const askConfirmation = async (question: string) => {
  if (!process.stdin.isTTY) throw new Error('Confirmation needs a terminal; pass --yes to skip it')
  return ask(question, process.stdin, process.stdout)
}

export const askTokenRole = async (roles: readonly string[], input: Input = process.stdin, output: NodeJS.WritableStream = process.stderr) => {
  const choices = roles.join(', ')
  if (!input.isTTY) throw new Error(`Without a terminal, pass --role with one of ${choices}`)
  return (await ask(`Role (${choices}): `, input, output)).trim()
}
