import { runChild } from './child-process'
import { type MobileDeps, type MobileInput, mobileChildEnv, mobileRun } from './run'

/** The `protobase dev` a live run starts: the port it listens on, and what closes it. */
export type LiveDevServer = { port: number; close: () => Promise<void> }

/** Starts `protobase dev`, which calls `onApiExit` instead of exiting when its API process ends while serving. */
export type StartDev = (onApiExit: (code: number) => void) => Promise<LiveDevServer>

/** Calls `stop` on Ctrl+C, and gives what stops listening. */
export type OnStopSignal = (stop: () => void) => () => void

// SIGINT only: on SIGTERM Vite closes the dev server and exits on its own, as it does for plain protobase dev, and the
// child gets the signal from runChild.
const onProcessStop: OnStopSignal = (stop) => {
  process.on('SIGINT', stop)
  return () => void process.off('SIGINT', stop)
}

// No `team`: an iPhone cannot open the dev server, which serves plain http on this machine only.
export type MobileDevInput = Omit<MobileInput, 'api' | 'live' | 'env' | 'release' | 'team'>

/**
 * `protobase ios dev` and `android dev`, and `protobase dev --ios` and `--android`: starts protobase dev, then runs the
 * app live against it, in one process. Ctrl+C, or the dev API process ending, stops Capacitor first, so it reverts the
 * live URL it wrote, then closes the dev server; Capacitor failing closes the dev server too, and throws. Gives the
 * exit code.
 */
export const mobileDev = async (input: MobileDevInput, startDev: StartDev, out: (text: string) => void, deps: MobileDeps = {}, onStopSignal = onProcessStop) => {
  // Taken before dev starts, which writes the database URL and more into this process's environment.
  const env = mobileChildEnv(input.projectDir)
  const stopping = new AbortController()
  let code = 0
  const dev = await startDev((apiCode) => {
    code = apiCode || 1
    stopping.abort()
  })
  const stopListening = onStopSignal(() => stopping.abort())
  // Every child the run starts from here on ends once the command stops, and none starts after.
  const run = deps.run ?? runChild
  const stoppable: MobileDeps['run'] = (command, args, options) => run(command, args, { ...options, signal: stopping.signal })
  const failure = await mobileRun({ ...input, env, live: dev.port }, out, { ...deps, run: stoppable }).then(
    () => undefined,
    (error: Error) => error,
  )
  stopListening()
  await dev.close()
  // A child ended by the stop fails, as Capacitor does when stopped while it builds; that is no failure of the run.
  if (failure && !stopping.signal.aborted) throw failure
  return code
}
