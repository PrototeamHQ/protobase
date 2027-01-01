import { l, view } from '@protobase/schema'
import type { equipmentPhotos } from './data'

/** Reached from the page of the equipment. */
export const equipmentPhotosView = view<typeof equipmentPhotos>('equipment_photos')
  .nav({ hidden: true })
  .names({ singular: 'Equipment photo', plural: 'Equipment photos' })
  .fields((r) => ({ equipment_id: r.equipment_id.label('Equipment') }))
  .list((r) => ({ columns: [r.photo, r.caption, r.equipment_id] }))
  .layout((r) => [l.section('Photo', [r.photo, r.caption, r.equipment_id])])
