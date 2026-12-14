import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// A host reads what the serve runtime does from its image's labels without running it: these keep them in the image.
const dockerfile = readFileSync(path.resolve(__dirname, '../../docker/protobase/Dockerfile'), 'utf8')

describe("the serve runtime image's labels", () => {
  it('say the relay switch starts an app the relay cannot serve without it', () => {
    expect(dockerfile).toMatch(/^LABEL net\.protobase\.serve\.relay-switch=tolerant$/m)
  })
})
