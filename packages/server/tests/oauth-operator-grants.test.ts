import { it } from 'vitest'
import { checkChange, checkGrants } from './support/issuer-matrix'

it('limits an operator client at a shared issuer', () => checkGrants('operator'))
it('refuses outstanding grants when a registered id also appears in config', () => checkChange('declared and registered'))
