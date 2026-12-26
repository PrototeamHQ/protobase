type Pending<Person> = { ids: readonly string[]; resolve: (rows: Person[]) => void; reject: (error: unknown) => void }

/** Joins lookups from the same render into requests of up to 100 ids, then gives each caller its own results. */
const loader = <Person>(read: (ids: string[]) => Promise<Person[]>, idOf: (person: Person) => string) => {
  let pending: Pending<Person>[] = []
  const flush = async () => {
    const queued = pending
    pending = []
    const ids = [...new Set(queued.flatMap((request) => request.ids))]
    try {
      const batches = []
      for (let first = 0; first < ids.length; first += 100) batches.push(read(ids.slice(first, first + 100)))
      const rows = new Map((await Promise.all(batches)).flatMap((people) => people.map((person) => [idOf(person), person] as const)))
      for (const { ids, resolve } of queued) resolve(ids.flatMap((id) => rows.has(id) ? [rows.get(id)!] : []))
    } catch (error) {
      for (const { reject } of queued) reject(error)
    }
  }
  return (ids: readonly string[]) => new Promise<Person[]>((resolve, reject) => {
    if (pending.length === 0) queueMicrotask(() => void flush())
    pending.push({ ids, resolve, reject })
  })
}

/** Batches lookups on one client for one viewer, keeping the query cache's individual requests and results. */
export const batchPeople = <Client extends object, Person>(read: (client: Client, ids: string[]) => Promise<Person[]>, idOf: (person: Person) => string) => {
  const clients = new WeakMap<Client, { viewer: string; load: ReturnType<typeof loader<Person>> }>()
  return (client: Client, viewer: string, ids: readonly string[]) => {
    let active = clients.get(client)
    if (active?.viewer !== viewer) {
      active = { viewer, load: loader((ids) => read(client, ids), idOf) }
      clients.set(client, active)
    }
    return active.load(ids)
  }
}
