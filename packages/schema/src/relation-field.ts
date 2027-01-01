import { Field } from './field'

/** `f.relation(resource)`: a field holding the key of a record of another resource. */
export class RelationField<V> extends Field<V> {
  /**
   * The columns that hold the other record's key, in the order of that key, for a resource with a key of several
   * columns. See [Keys and relations](docs/website/src/content/docs/reference/data-config.mdx#keys-and-relations).
   */
  columns(columns: string[]) {
    return this.with({ relation: { ...this.meta.relation!, columns } })
  }

  /**
   * Only the records the caller may do `can` on may be picked, each organization's by their role there: `update`,
   * `delete` or an action the other resource declares, such as `.picks({ can: 'deploy' })`. The field's picker offers no
   * other, and a write that picks another is refused. Written right after `f.relation()`. See
   * [Picks by role](docs/website/src/content/docs/reference/access.mdx#picks-by-role).
   */
  picks(picks: { can: string }) {
    return this.with({ relation: { ...this.meta.relation!, picks: { can: picks.can } } })
  }
}
