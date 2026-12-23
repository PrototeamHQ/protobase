import { describe, expect, it } from 'vitest'
import { npmWaitStep, published, serveTimings } from './serve-clock'
import type { ApiJob, ApiRun } from './timings'

const start = Date.parse('2026-11-09T19:56:00Z')
const at = (seconds: number) => new Date(start + seconds * 1000).toISOString()
const job = (name: string, from: number, to: number, conclusion = 'success'): ApiJob => ({ name, conclusion, created_at: at(from), started_at: at(from), completed_at: at(to) })
const waiting = (name: string, from: number, waitEnd: number, to: number): ApiJob => ({
  ...job(name, from, to),
  steps: [
    { name: 'Set up job', conclusion: 'success', completed_at: at(from + 5) },
    { name: npmWaitStep, conclusion: 'success', completed_at: at(waitEnd) },
  ],
})
const run: ApiRun = { id: 7, event: 'push', run_started_at: at(0), updated_at: at(740), html_url: '' }

// A release that waited 20s for its concurrency group, published at 6m40s, saw npm serve the packages at 10m20s and
// whose images ended at 12m, before the shell site.
const jobs = [
  job('plan', 20, 40),
  job('check / check', 20, 300),
  waiting('publish', 380, 620, 625),
  waiting('image / build (linux/amd64, ubuntu-latest)', 625, 650, 690),
  waiting('image-dev / build (linux/arm64, ubuntu-24.04-arm)', 625, 645, 700),
  job('image / manifest', 690, 720),
  job('shell-site', 625, 730),
  job('release-speed', 731, 735),
]

// The same release from before the publish job waited, when only each image leg did.
const legJobs = [
  job('plan', 20, 40),
  job('check / check', 20, 300),
  job('publish', 380, 400),
  waiting('image / build (linux/amd64, ubuntu-latest)', 400, 640, 690),
  waiting('image-dev / build (linux/arm64, ubuntu-24.04-arm)', 400, 620, 700),
  job('image / manifest', 690, 720),
  job('release-speed', 721, 730),
]

describe('published', () => {
  it('holds when the publish job succeeded', () => {
    expect(published(jobs)).toBe(true)
    expect(published([job('publish', 0, 10, 'skipped')])).toBe(false)
    expect(published([job('plan', 0, 10)])).toBe(false)
  })
})

describe('serveTimings', () => {
  it("ends at the publish job's npm wait and times the images without the later shell site and report", () => {
    expect(serveTimings(run, jobs)).toMatchObject({ wall: 620, queue: 20, run: 600, images: 700 })
  })

  it("ends at the earliest image leg's npm wait in a run from before the publish job waited", () => {
    expect(serveTimings(run, legJobs)).toMatchObject({ wall: 620, queue: 20, run: 600, images: 700 })
  })

  it('fails on a run that published without a completed npm wait', () => {
    const skipped = legJobs.map((j) => (j.name.startsWith('image') ? { ...j, conclusion: 'skipped', steps: [] } : j))
    expect(() => serveTimings(run, skipped)).toThrow(`release run 7 published, but no job completed its "${npmWaitStep}" step`)
    const failed = jobs.map((j) => (j.steps ? { ...j, steps: j.steps.map((s) => ({ ...s, conclusion: 'failure' })) } : j))
    expect(() => serveTimings(run, failed)).toThrow('no job completed')
  })
})
