import type { Client } from './client'
import type { ResourceRef } from './types'

const nameOf = (resource: ResourceRef) => (typeof resource === 'string' ? resource : resource.toModel().name)

/**
 * One client over the app's own API and the sources it draws resources from: a call about a resource goes to the API
 * that serves it (`sourceOf` gives a source's client, or `undefined` for the app's own), and `meta`, `invoke`, function sockets, the
 * public forms, the relay, the bridges and the user's devices, notifications, status and consent go to the app's own. A batch goes to the one API all its writes are for; one that writes to two cannot be atomic, so it is
 * refused before anything is sent.
 */
export const routedClient = (own: Client, sourceOf: (resource: string) => Client | undefined): Client => {
  const to = (resource: ResourceRef) => sourceOf(nameOf(resource)) ?? own
  return {
    list: (resource, params) => to(resource).list(resource, params),
    search: (resource, params) => to(resource).search(resource, params),
    get: (resource, key) => to(resource).get(resource, key),
    create: (resource, body) => to(resource).create(resource, body),
    update: (resource, key, patch, etag) => to(resource).update(resource, key, patch, etag),
    remove: (resource, key, options) => to(resource).remove(resource, key, options),
    undelete: (resource, key) => to(resource).undelete(resource, key),
    generate: (resource, key, action) => to(resource).generate(resource, key, action),
    createFrom: (resource, key, action, inputs) => to(resource).createFrom(resource, key, action, inputs),
    updateFrom: (resource, key, action, inputs, etag) => to(resource).updateFrom(resource, key, action, inputs, etag),
    reveal: (resource, key, field) => to(resource).reveal(resource, key, field),
    history: (resource, key, options) => to(resource).history(resource, key, options),
    recordSync: (resource, key) => to(resource).recordSync(resource, key),
    settle: (resource, key, choice) => to(resource).settle(resource, key, choice),
    comments: (resource, key, options) => to(resource).comments(resource, key, options),
    comment: (resource, key, input) => to(resource).comment(resource, key, input),
    mentionable: (resource, key, query) => to(resource).mentionable(resource, key, query),
    batchWrite: (ops) => {
      const apis = [...new Set(ops.map((op) => to(op.resource)))]
      if (apis.length > 1) return Promise.reject(new Error(`A batch writes to one API, but these writes are for ${[...new Set(ops.map((op) => nameOf(op.resource)))].join(', ')}, which different APIs serve`))
      return (apis[0] ?? own).batchWrite(ops)
    },
    facets: (resource, field, options) => to(resource).facets(resource, field, options),
    aggregate: (resource, params) => to(resource).aggregate(resource, params),
    series: (resource, params) => to(resource).series(resource, params),
    histogram: (resource, field, options) => to(resource).histogram(resource, field, options),
    batchAggregates: (resource, batch) => to(resource).batchAggregates(resource, batch),
    map: (resource, params) => to(resource).map(resource, params),
    seek: (resource, params) => to(resource).seek(resource, params),
    meta: (etag, options) => own.meta(etag, options),
    fileReadUrl: (resource, file) => to(resource).fileReadUrl(resource, file),
    document: (resource, key, name, options) => to(resource).document(resource, key, name, options),
    invoke: (name, options) => own.invoke(name, options),
    functionSocketUrl: (name, query) => own.functionSocketUrl(name, query),
    upload: (resource, field, file, options) => to(resource).upload(resource, field, file, options),
    form: (name, about, submission) => own.form(name, about, submission),
    forms: (about) => own.forms(about),
    formChallenge: (name) => own.formChallenge(name),
    submitForm: (name, values, proof, version, about) => own.submitForm(name, values, proof, version, about),
    saveForm: (name, values, options) => own.saveForm(name, values, options),
    uploadToForm: (name, field, file, options) => own.uploadToForm(name, field, file, options),
    channel: (resource, key) => own.channel(resource, key),
    relay: own.relay,
    bridges: own.bridges,
    devices: own.devices,
    notifications: own.notifications,
    recordGrants: own.recordGrants,
    status: own.status,
    syncStatus: own.syncStatus,
    consent: own.consent,
    strongSignInAt: own.strongSignInAt,
    socketTicket: own.socketTicket,
    rings: own.rings,
    callGuests: own.callGuests,
    calls: (resource, key) => to(resource).calls(resource, key),
    watchCalls: (resource, key, handlers) => to(resource).watchCalls(resource, key, handlers),
    // The types are those of the API that serves the workflows
    workflowTypes: () => to('workflows').workflowTypes(),
    workflowRunTrace: (runId, held) => to('workflow_runs').workflowRunTrace(runId, held),
    runnerRegistration: (runner) => to('workflow_runners').runnerRegistration(runner),
  }
}
