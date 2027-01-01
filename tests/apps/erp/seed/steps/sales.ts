import type { Db } from '../../db/connection'
import { invoiceFor } from '../builders/invoice'
import { orderAt } from '../builders/order'
import { quoteFor } from '../builders/quote'
import { copyRows } from '../copy'
import { iso, isoDate, money, row } from '../format'
import type { World } from '../world'

// Line ids leave room for nine positions per quote, order and invoice.
const lineId = (parent: number, position: number) => (parent - 1) * 10 + position

function* quoteRows(world: World) {
  for (const org of world.orgs) {
    for (let ordinal = 0; ordinal < org.orderCount; ordinal++) {
      const order = orderAt(org, ordinal)
      const quote = quoteFor(org, ordinal, order)
      if (!quote) continue
      yield row(quote.id, org.id, quote.number, order.company.id, order.personId, quote.status, isoDate(quote.issuedAt), isoDate(quote.validUntil), 'EUR', money(order.vatRate * 100), money(order.subtotalCents), money(order.vatCents), money(order.totalCents), iso(quote.issuedAt), iso(order.createdAt))
    }
  }
}

function* quoteLineRows(world: World) {
  for (const org of world.orgs) {
    for (let ordinal = 0; ordinal < org.orderCount; ordinal++) {
      const order = orderAt(org, ordinal)
      const quote = quoteFor(org, ordinal, order)
      if (!quote) continue
      for (const line of order.lines) {
        yield row(lineId(quote.id, line.position), quote.id, org.id, line.position, line.productId, line.description, line.quantity, money(line.unitPriceCents), iso(quote.issuedAt), iso(quote.issuedAt))
      }
    }
  }
}

function* orderRows(world: World) {
  for (const org of world.orgs) {
    for (let ordinal = 0; ordinal < org.orderCount; ordinal++) {
      const order = orderAt(org, ordinal)
      yield row(order.id, org.id, order.number, quoteFor(org, ordinal, order)?.id ?? null, order.company.id, order.personId, order.ownerId, order.status, 'EUR', money(order.discount * 100), money(order.vatRate * 100), money(order.subtotalCents), money(order.vatCents), money(order.totalCents), order.paid, order.notes, iso(order.createdAt), iso(order.updatedAt))
    }
  }
}

function* orderLineRows(world: World) {
  for (const org of world.orgs) {
    for (let ordinal = 0; ordinal < org.orderCount; ordinal++) {
      const order = orderAt(org, ordinal)
      for (const line of order.lines) {
        yield row(lineId(order.id, line.position), order.id, org.id, line.position, line.productId, line.description, line.quantity, money(line.unitPriceCents), iso(order.createdAt), iso(order.createdAt))
      }
    }
  }
}

function* invoiceRows(world: World) {
  for (const org of world.orgs) {
    for (let ordinal = 0; ordinal < org.orderCount; ordinal++) {
      const order = orderAt(org, ordinal)
      const invoice = invoiceFor(org, ordinal, order)
      if (!invoice) continue
      yield row(invoice.id, org.id, invoice.number, order.id, order.company.id, invoice.status, isoDate(invoice.issuedAt), isoDate(invoice.dueAt), 'EUR', money(order.vatRate * 100), money(order.subtotalCents), money(order.vatCents), money(order.totalCents), iso(invoice.createdAt), iso(invoice.updatedAt))
    }
  }
}

// Invoice lines mirror the order lines.
function* invoiceLineRows(world: World) {
  for (const org of world.orgs) {
    for (let ordinal = 0; ordinal < org.orderCount; ordinal++) {
      const order = orderAt(org, ordinal)
      const invoice = invoiceFor(org, ordinal, order)
      if (!invoice) continue
      for (const line of order.lines) {
        yield row(lineId(invoice.id, line.position), invoice.id, org.id, line.position, line.productId, line.description, line.quantity, money(line.unitPriceCents), iso(invoice.createdAt), iso(invoice.createdAt))
      }
    }
  }
}

export const seedSales = async (sql: Db, world: World) => {
  await copyRows(sql, 'sales.quotes (id, organization_id, number, company_id, person_id, status, issued_at, valid_until, currency_code, vat_rate, subtotal, vat, total, created_at, updated_at)', quoteRows(world))
  await copyRows(sql, 'sales.quote_lines (id, quote_id, organization_id, position, product_id, description, quantity, unit_price, created_at, updated_at)', quoteLineRows(world))
  await copyRows(sql, 'sales.orders (id, organization_id, number, quote_id, company_id, person_id, owner_id, status, currency_code, discount_percent, vat_rate, subtotal, vat, total, paid, notes, created_at, updated_at)', orderRows(world))
  await copyRows(sql, 'sales.order_lines (id, order_id, organization_id, position, product_id, description, quantity, unit_price, created_at, updated_at)', orderLineRows(world))
  await copyRows(sql, 'sales.invoices (id, organization_id, number, order_id, company_id, status, issued_at, due_at, currency_code, vat_rate, subtotal, vat, total, created_at, updated_at)', invoiceRows(world))
  await copyRows(sql, 'sales.invoice_lines (id, invoice_id, organization_id, position, product_id, description, quantity, unit_price, created_at, updated_at)', invoiceLineRows(world))
}
