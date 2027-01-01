import { createChallenge, randomInt, verifySolution } from 'altcha-lib'
import { deriveKey } from 'altcha-lib/algorithms/web/sha'
import { ApiError, type FormAbout, type FormProof, type PublicForm } from '@protobase/client'
import type { RecordAddress } from '@protobase/schema'

type Row = Record<string, unknown>

// The fake server's own secret: its challenges are signed and checked as the real server's are.
const secret = 'fake forms'

const refused = (status: number, slug: string, detail: string) => new ApiError({ type: `urn:protobase:problem:${slug}`, title: status === 429 ? 'Too Many Requests' : 'Bad Request', status, detail })

/**
 * The public forms of the fake API: each described as the server does, a real bot check that takes the browser a few
 * rounds, and a submission that creates a row through `create`, unless `submit` answers it, to refuse it. A form with
 * `about` is listed and opened for that record, the others for none.
 */
export const fakeForms = (forms: readonly PublicForm[], create: (resource: string, values: Row) => Promise<unknown>, submit?: (name: string, values: Row) => Promise<void>) => {
  const find = (name: string) => {
    const form = forms.find((entry) => entry.name === name)
    if (!form) throw refused(404, 'not-found', `There is no form "${name}"`)
    return form
  }
  const checkProof = async (name: string, proof: FormProof | undefined) => {
    const result = proof && (await verifySolution({ ...proof, deriveKey, hmacSignatureSecret: secret }))
    if (!result?.verified || proof?.challenge.parameters.data?.form !== name) throw refused(400, 'bot-check-failed', 'The check that you are not a bot failed; send the form again')
  }
  const isAbout = ({ about }: PublicForm, asked?: RecordAddress) => about?.resource === asked?.resource && about?.key === asked?.key
  return {
    form: async (name: string, about?: RecordAddress) => {
      const form = find(name)
      if (about && !isAbout(form, about)) throw refused(404, 'not-found', 'There is no such record')
      return form
    },
    forms: async (about?: RecordAddress): Promise<{ about?: FormAbout; forms: Array<{ name: string; title: string }> }> => {
      const fitting = forms.filter((form) => isAbout(form, about))
      return { ...(about && fitting[0]?.about && { about: fitting[0].about }), forms: fitting.map(({ name, title }) => ({ name, title: title ?? name })) }
    },
    formChallenge: async (name: string) =>
      createChallenge({ algorithm: 'SHA-256', cost: 1, deriveKey, counter: randomInt(200, 50), data: { form: find(name).name }, hmacSignatureSecret: secret }),
    submitForm: async (name: string, values: Row, proof?: FormProof) => {
      const form = find(name)
      if (form.access === 'public') await checkProof(name, proof)
      if (submit) return submit(name, values)
      await create(form.resource.name, values)
    },
  }
}
