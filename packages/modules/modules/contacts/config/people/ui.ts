import { view } from '@protobase/schema'
import type { people } from './data'

export const peopleView = view<typeof people>('people')
  .names({ singular: 'Person', plural: 'People' })
  .icon('users')
  .fields((r) => ({
    company_id: r.company_id.label('Company'),
    user_id: r.user_id.label('User ID').help('The account this person signs in with. It opens what the app shows the contacts of this company.'),
  }))
  .list((r) => ({ columns: [r.first_name, r.last_name, r.company_id, r.email, r.phone, r.job_title] }))
