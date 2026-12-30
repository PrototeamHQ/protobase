import { createRequire } from 'node:module'

// A scheduled job's definition fails synchronously on a bad schedule, so the parser is required on first use. The
// literal `require` lets a bundler inline the parser, for the standalone runtime without node_modules; Node and Vite's
// module runner give an ES module no `require`.
const cronParser = () => typeof require === 'function' ? require('cron-parser') : createRequire(import.meta.url)('cron-parser')

export const parseSchedule = (schedule, options) => cronParser().CronExpressionParser.parse(schedule, options)
