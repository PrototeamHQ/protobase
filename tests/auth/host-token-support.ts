import { expect } from 'vitest'
import { defineTool } from '../../packages/server/src/assistant/tools'

export const origin = 'http://localhost:5173'
export const email = 'ana@example.com'
export const secret = 'test-secret-test-secret-test-secret-1234'

export const readRole = defineTool({
  name: 'read_role',
  description: 'Reads the caller’s role.',
  parameters: { type: 'object', properties: {} },
  run: async (_args, { session }) => JSON.stringify(session.user.roles),
})

export const rpcResult = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(200)
  const body = await response.text()
  const data = body.trimStart().startsWith('{') ? body : body.split('\n').find((line) => line.startsWith('data: '))!.slice(6)
  const message = JSON.parse(data)
  expect(message.error).toBeUndefined()
  return message.result
}
