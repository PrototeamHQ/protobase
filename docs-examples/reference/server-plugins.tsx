/** @jsxImportSource @protobase/layout */
import { z } from 'zod'
import { Field, Page, RecordCard, Show, Text, page, tree } from '@protobase/layout'
import { f } from '@protobase/schema'
import { defineServerPlugin } from '@protobase/server'

// A plugin any app with `tasks` can run: a review page drawn with a named tree of its own, a flow that calls its
// function, a reader field that marks the large tasks, and a hint for the field it adds.

const ReviewLine = tree('ReviewLine', { needs: 'record' }, (
  <>
    <Text>{'{{title}}'}</Text>
    <Show when="is_large = true">
      <Field source="estimate" />
    </Show>
  </>
))

export default defineServerPlugin({
  name: 'review-tools',
  settings: z.object({ largeFrom: z.number().default(8) }),
  contribute: ({ settings }) => ({
    pages: [
      page('review', (
        <Page title="Review">
          <RecordCard resource="tasks">
            <ReviewLine />
          </RecordCard>
        </Page>
      )),
    ],
    actions: { tasks: (a) => [a.flow('request-review', { label: 'Request review', steps: [{ call: 'review-request', body: { id: '{{id}}' } }] })] },
    readerFields: {
      tasks: { is_large: { field: f.boolean(), reads: ['estimate'], compute: (records) => records.map((task) => Number(task.estimate) >= settings.largeFrom) } },
    },
    fields: { tasks: { is_large: { label: 'Large' } } },
    functions: { 'review-request': async () => Response.json({ requested: true }) },
  }),
})
