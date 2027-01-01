import { defineConfig } from '@protobase/config'
import { contacts, financials, products, staff } from '@protobase/modules'

// The whole app, as one object. Its code is found by its path: resources in config/, roles in config/roles.ts, the
// auth hooks in auth/hooks.ts and the API functions in functions/. Its address and secret are Protobase's defaults, PROTOBASE_URL and PROTOBASE_SECRET (see
// .env.example).
export default defineConfig({
  // The time zone of the jobs' schedules, such as the invoices module's nightly overdue check.
  timezone: 'Europe/Amsterdam',
  auth: {
    // `admin` is the superuser, in every organization; the others are held per organization (or globally, by a few).
    roles: {
      admin: 'Superuser',
      auditor: 'Auditor',
      manager: { label: 'Manager', grants: ['sales', 'accountant', 'warehouse', 'editor'] },
      sales: 'Sales',
      accountant: 'Accountant',
      warehouse: 'Warehouse',
      editor: 'Editor',
      integration: 'Integration',
    },
    // New users and organizations take their ids from the ERP's own sequences (auth/hooks.ts); organization 1 is the
    // one the base seed makes (seed/base-organization.ts).
    organizations: { enabled: true, default: { id: '1', name: 'ERP', slug: 'erp' }, existingUsersRole: 'sales' },
  },
  // Contacts, products, stock, quotes, orders, invoices and staff come from the official modules. config/ holds what only
  // this app has, and adds to theirs, such as the owner, discount and payment of an order (config/orders/sales.ts).
  modules: [contacts(), products({ stock: true }), financials({ currency: 'EUR', quotes: true, orders: true, invoices: true }), staff()],
  // Draws the documents the config declares, such as the invoices module's PDF.
  documents: { renderers: ['@protobase/documents/server'] },
})
