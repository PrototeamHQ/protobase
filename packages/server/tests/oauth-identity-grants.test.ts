import { it } from 'vitest'
import { checkChange, checkGrants } from './support/issuer-matrix'

it('limits a declared client at a shared issuer', () => checkGrants('declared'))
it('refuses outstanding grants when the declaration is removed', () => checkChange('declaration removed'))
