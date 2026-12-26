type Pending<Person> = { ids: readonly string[]; resolve: (rows: Person[]) => void; reject: (error: unknown) => void }

/** Whether a stored id can be sent to a people or status lookup. */
export const canLookUpPerson = (id: string) => id.length > 0 && id.length <= 200

/** Joins lookups from the same render into requests of up to 100 ids, then gives each caller its own results. */
const loader = <Person>(read: (ids: string[]) => Promise<Person[]>, idOf: (person: Person) => string) => {
  let pending: Pending<Person>[] = []
  const flush = async () => {
    const queued = pending
    pending = []
    const ids = [...new Set(queued.flatMap((request) => request.ids))].filter(canLookUpPerson)
    const batches = new Map<string, Promise<Map<string, Person>>>()
    for (let first = 0; first < ids.length; first += 100) {
      const keys = ids.slice(first, first + 100)
      const rows = Promise.resolve().then(() => read(keys)).then((people) => new Map(people.map((person) => [idOf(person), person])))
      for (const id of keys) batches.set(id, rows)
    }
    for (const { ids, resolve, reject } of queued) {
      const rows = ids.map(async (id) => (await batches.get(id))?.get(id))
      void Promise.all(rows).then((people) => resolve(people.flatMap((person) => person === undefined ? [] : [person])), reject)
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
