import { it } from 'vitest'
import { checkGrants } from './support/issuer-matrix'

it('limits a dynamic client at a shared issuer', () => checkGrants('dynamic'))
