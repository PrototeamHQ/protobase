import { it } from 'vitest'
import { checkGrants } from './support/issuer-matrix'

it('limits a document MCP client at a shared issuer', () => checkGrants('document'))
