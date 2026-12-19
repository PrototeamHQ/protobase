import { l, view } from '@protobase/schema'
import type { listings } from './data'
import { energyLabelColors, energyLabelLabels, propertyTypeLabels } from './labels'

// A listing's further photos, after its cover: on its cards and in its page's gallery.
const photos = { resource: 'listing_photos', field: 'listing_id', image: 'photo', sort: 'position' }

const keyFactsHelp = 'A purchase price, a rent or both: a home for sale can be let in the meantime.'
const viewingHelp = 'Call the agency or the agent to plan a viewing.'

/**
 * What everyone sees of a listing: the cards with their photos first, arrows through the rest and a heart to save it,
 * the table and the filters of a portal, and "Save search" to keep the filters set as one of the member's searches. Its
 * page reads as a listing on a portal: the photos, a row of key facts under their icons, the description and a table of
 * its features, without the help lines meant for whoever edits it.
 */
export const listingsView = view<typeof listings>('listings')
  .title((r) => r.address)
  .names({ singular: 'Listing', plural: 'Listings' })
  .nav({ group: 'Browse', order: 1 })
  .searchResult((r) => ({ title: r.address, subtitle: r.place_id }))
  .fields((r) => ({
    agency_id: r.agency_id.label('Agency'),
    postal_code: r.postal_code.label('Postal code'),
    place_id: r.place_id.label('Place'),
    property_type: r.property_type.label('Type').valueLabels(propertyTypeLabels).icon('house'),
    status: r.status.format('badge').valueLabels({ available: 'Available', under_offer: 'Under offer', sold: 'Sold', let: 'Let' }),
    purchase_price: r.purchase_price.label('Purchase price').prefix('€').currency('EUR').decimals(0).help('The asking price. Empty when the home is not for sale.').icon('tag'),
    rent_price: r.rent_price.label('Rent').prefix('€').currency('EUR').suffix(' /month').decimals(0).help('The rent per month. Empty when the home is not for rent.').icon('key'),
    for_sale: r.for_sale.label('For sale'),
    for_rent: r.for_rent.label('For rent'),
    price_per_m2: r.price_per_m2.label('Price per m²').prefix('€').currency('EUR').decimals(0).help('From the purchase price.'),
    living_area: r.living_area.label('Living area').suffix(' m²').icon('ruler'),
    plot_area: r.plot_area.label('Plot').suffix(' m²').icon('land-plot'),
    rooms: r.rooms.icon('door-open'),
    bedrooms: r.bedrooms.icon('bed'),
    bathrooms: r.bathrooms.icon('bath'),
    built_year: r.built_year.label('Built'),
    energy_label: r.energy_label.label('Energy label').format('badge').valueLabels(energyLabelLabels).valueColors(energyLabelColors).badgeShape('arrow').icon('leaf'),
    latitude: r.latitude.help('Decimal degrees, WGS84.').decimals(6),
    longitude: r.longitude.help('Decimal degrees, WGS84.').decimals(6),
    position_exact: r.position_exact.label('Exact position').help('Off when the listing gives its position only roughly: the map marks it as approximate.'),
    photo: r.photo.label('Cover photo'),
    description: r.description.multiline(),
    agent_name: r.agent_name.label('Agent'),
    agent_phone: r.agent_phone.label('Agent phone'),
    published_at: r.published_at.label('Published').help('Empty while the listing is a draft that only admins see.'),
  }))
  .list((r, d) => ({
    columns: [r.address, r.place_id, r.property_type, r.purchase_price, r.rent_price, r.living_area, r.rooms, r.energy_label, r.status, r.published_at],
    sort: [[r.published_at, 'desc']],
    search: [r.address, r.postal_code],
    displays: [
      d.cards(
        { image: r.photo, title: r.address, amount: [r.purchase_price, r.rent_price], badge: r.status, meta: [r.living_area, r.bedrooms, r.energy_label], footer: [r.place_id, r.agent_name], flags: [r.garden, r.balcony, r.parking] },
        { label: 'Photos', photos, favorite: { resource: 'favorites', field: 'listing_id', label: 'Save to favorites' } },
      ),
      d.map({ latitude: r.latitude, longitude: r.longitude, exact: r.position_exact }, { label: 'Map' }),
    ],
    default: 'cards',
  }))
  .filters((r, w) => [
    w.flags([r.for_sale, r.for_rent], { label: 'Offer' }),
    w.facets(r.place_id, { search: true }),
    w.facets(r.property_type),
    w.range(r.purchase_price, { histogram: true }),
    w.range(r.rent_price, { histogram: true }),
    w.range(r.living_area),
    w.facets(r.bedrooms),
    w.facets(r.energy_label),
    w.facets(r.status),
    w.toggle(r.garden),
    w.toggle(r.balcony),
    w.toggle(r.parking),
  ])
  .saveSearch({ resource: 'saved_searches' })
  .recordMode('read')
  .helpWhen('editing')
  .layout((r) => [
    l.gallery('Photos', { image: r.photo, photos }),
    l.section('Key facts', [r.purchase_price, r.rent_price, r.price_per_m2, r.property_type, r.living_area, r.plot_area, r.rooms, r.bedrooms, r.bathrooms, r.energy_label], { help: keyFactsHelp, presentation: 'facts' }),
    l.section('About this home', [r.description]),
    l.section('Features', [r.built_year, r.garden, r.balcony, r.parking]),
    l.map('Location', { latitude: r.latitude, longitude: r.longitude }),
    l.section('Address', [r.address, r.postal_code, r.place_id]),
    l.section('Viewing', [r.agency_id, r.agent_name, r.agent_phone], { help: viewingHelp, helpWhen: 'always' }),
    l.sidebar([r.published_at]),
    l.related('Your notes', { resource: 'notes', field: 'listing_id', sort: 'updated_at desc', columns: ['body', 'updated_at'], empty: 'No notes yet: only you see the notes you add.' }),
  ])

/**
 * Signed in, a listing can be saved to favorites, taken off them again, and noted on: which of the first two the page
 * offers follows `is_favorite`, worked out for the reader. The note's form starts with the listing chosen; whoever
 * writes it is its only reader.
 */
export const memberListingsView = listingsView
  .actions((a) => [
    a.create('save_favorite', { label: 'Save to favorites', icon: 'heart', resource: 'favorites', values: { listing_id: '{{id}}' }, when: 'is_favorite = false' }),
    a.flow('remove_favorite', { label: 'Remove from favorites', icon: 'heart', steps: [{ call: 'remove-favorite', body: { listing_id: '{{id}}' } }], when: 'is_favorite = true' }),
    a.link('add_note', { label: 'Add a note', icon: 'file-text', to: { kind: 'create', resource: 'notes', values: { listing_id: '{{id}}' } } }),
  ])
  .forRoles(['member'])

/**
 * Admins edit the listings: their page is everyone's with the sections only an editor needs, the position on the map,
 * the status, cover photo and publishing, and the photos as records to add, reorder and caption.
 */
export const adminListingsView = memberListingsView
  .layout((r) => [
    l.gallery('Photos', { image: r.photo, photos }),
    l.section('Key facts', [r.purchase_price, r.rent_price, r.price_per_m2, r.property_type, r.living_area, r.plot_area, r.rooms, r.bedrooms, r.bathrooms, r.energy_label], { help: keyFactsHelp, presentation: 'facts' }),
    l.section('About this home', [r.description]),
    l.section('Features', [r.built_year, r.garden, r.balcony, r.parking]),
    l.map('Location', { latitude: r.latitude, longitude: r.longitude }),
    l.section('Address', [r.address, r.postal_code, r.place_id]),
    l.section('Viewing', [r.agency_id, r.agent_name, r.agent_phone], { help: viewingHelp, helpWhen: 'always' }),
    l.section('Map position', [r.latitude, r.longitude, r.position_exact]),
    l.section('Publishing', [r.status, r.photo, r.published_at]),
    l.related('Photo list', { resource: 'listing_photos', field: 'listing_id', sort: 'position', columns: ['position', 'caption', 'photo'] }),
    l.related('Your notes', { resource: 'notes', field: 'listing_id', sort: 'updated_at desc', columns: ['body', 'updated_at'], empty: 'No notes yet: only you see the notes you add.' }),
  ])
  .forRoles(['admin'])
