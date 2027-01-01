import { l, view } from '@protobase/schema'
import { jobKindLabels } from '../equipment_jobs/kinds'
import type { equipment } from './data'

export const equipmentView = view<typeof equipment>('equipment')
  .title((r) => r.name)
  .names({ singular: 'Equipment', plural: 'Equipment' })
  .icon('settings')
  .fields((r) => ({
    company_id: r.company_id.label('Company'),
    address: r.address.help('Where it stands, such as the street and city, or the room in a building.'),
    product_id: r.product_id.label('Product').help('What it was sold as, if it came from your catalog.').scan({ by: 'sku' }),
    serial_number: r.serial_number.label('Serial number').help('As on the type plate. Leave it empty when it cannot be read.').format('code').scan(),
    serial_photo: r.serial_photo.label('Photo of the serial number'),
    installed_on: r.installed_on.label('Installed on'),
    warranty_until: r.warranty_until.label('Warranty until').help('The last day of the warranty.'),
  }))
  .list((r) => ({
    columns: [r.make, r.model, r.serial_number, r.company_id, r.address, r.installed_on, r.warranty_until],
    search: [r.name],
  }))
  .filters((r, w) => [w.facets(r.make), w.facets(r.company_id), w.facets(r.product_id, { secondary: true })])
  .actions((a) => [
    a.create('add_job', {
      label: 'Add a job',
      icon: 'wrench',
      resource: 'equipment_jobs',
      inputs: (i) => [
        i.choice('kind', { label: 'Type', options: Object.entries(jobKindLabels).map(([value, label]) => ({ value, label })) }),
        i.date('done_on', { label: 'Done on' }),
        i.text('description', { label: 'What was done', multiline: true, optional: true }),
        i.text('reference', { label: 'Reference', help: 'What it belongs to, such as a work order or invoice number.', optional: true }),
      ],
      values: { equipment_id: '{{id}}', kind: '{{@form.kind}}', done_on: '{{@form.done_on}}', description: '{{@form.description}}', reference: '{{@form.reference}}' },
    }),
    a.link('add_photo', { label: 'Add a photo', icon: 'camera', to: { kind: 'create', resource: 'equipment_photos', values: { equipment_id: '{{id}}' } } }),
  ])
  .layout((r) => [
    l.section('Equipment', [r.make, r.model, r.serial_number, r.serial_photo, r.product_id]),
    l.section('Place', [r.company_id, r.address]),
    l.section('Warranty', [r.installed_on, r.warranty_until]),
    l.related('Jobs', { resource: 'equipment_jobs', field: 'equipment_id', sort: 'done_on desc', columns: ['done_on', 'kind', 'description', 'reference'] }),
    l.gallery('Photos', { image: r.serial_photo, photos: { resource: 'equipment_photos', field: 'equipment_id', image: 'photo', sort: 'id' } }),
    l.related('More photos', { resource: 'equipment_photos', field: 'equipment_id', columns: ['photo', 'caption'] }),
  ])
