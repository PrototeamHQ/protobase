import { it } from 'vitest'
import { checkGrants } from './support/issuer-matrix'

it('limits an operator client at a shared issuer', () => checkGrants('operator'))
