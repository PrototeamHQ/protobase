/** A DNS record as the provider keeps it. */
export type DnsRecord = { id: string; type: 'CNAME'; name: string; content: string }

/** One batch of record changes: the deletes run first, then the new records, all of them or none. */
export type DnsBatch = { deletes: string[]; posts: Omit<DnsRecord, 'id'>[] }

// A DNS provider's batch endpoint, as the effect calls it; its address and token come from the app's environment.
export const dns = {
  /** Applies the batch in one call, and returns the records it made, in the order of its posts. */
  async batch(batch: DnsBatch): Promise<DnsRecord[]> {
    const response = await fetch(`${process.env.DNS_API_URL}/records/batch`, {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.DNS_API_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify(batch),
    })
    if (!response.ok) throw new Error(`The DNS provider refused the batch with ${response.status}`)
    return ((await response.json()) as { posts: DnsRecord[] }).posts
  },
}
