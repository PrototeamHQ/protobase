import { it } from 'vitest'
import { checkChange } from './support/issuer-matrix'

it('refuses outstanding grants when the declaration is removed', () => checkChange('declaration removed'))
it('refuses outstanding grants when a registered id also appears in config', () => checkChange('declared and registered'))
