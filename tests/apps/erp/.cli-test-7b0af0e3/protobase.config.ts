export default ({ env }: { env: Record<string, string | undefined> }) => ({
  url: 'http://localhost:1',
  secret: 'integration-test-secret-integration-test',
  auth: { schema: env.TEST_AUTH_SCHEMA },
  authenticate: { tenant: 1 },
  jobs: { note: {}, tick: { schedule: '* * * * *' } },
  documents: { renderers: ['@protobase/documents/server'] },
})
