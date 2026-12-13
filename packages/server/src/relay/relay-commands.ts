import type { RealtimeRelaySettings } from './relay-options'

/** One message to a channel's sockets, narrowed to `users` when it has them. */
export type PublishCommand = { kind: 'publish'; id: string; channel: string; users?: string[]; event: string; payload: Record<string, unknown> }

/** People who join or leave a channel on the sockets they have open. */
export type MembersCommand = { kind: 'add' | 'remove'; channel: string; users: string[] }

/** The app commands a dispatch sends the relay, in order. */
export type RelayCommand = PublishCommand | MembersCommand

/** A command the relay refused as malformed (`400`) or too large (`413`): sending it again changes nothing. */
export class RelayRefusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'RelayRefusal'
  }
}

/** The path and body a command is posted as: its body is what the relay's request limit counts. */
export const commandRequest = (command: RelayCommand) => {
  if (command.kind === 'publish') {
    const { kind: _, ...body } = command
    return { path: 'publish', body }
  }
  return { path: command.kind === 'add' ? 'channels/add' : 'channels/remove', body: { channel: command.channel, users: command.users } }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>

/**
 * The most bytes of user ids, as JSON, that one `channels/add` or `channels/remove` carries: half the relay's default
 * `request_bytes` of 64 KB, so a move of a whole organization goes in several commands rather than one the relay refuses.
 */
export const membersBytes = 32_768

const encoder = new TextEncoder()

// `users` in order, in runs whose ids take at most `membersBytes` as JSON, each holding one at least.
const runsOf = (users: readonly string[]) => {
  const runs: string[][] = []
  let run: string[] = []
  let bytes = 0
  for (const user of users) {
    const size = encoder.encode(JSON.stringify(user)).length + 1
    if (run.length > 0 && bytes + size > membersBytes) {
      runs.push(run)
      run = []
      bytes = 0
    }
    run.push(user)
    bytes += size
  }
  return run.length > 0 ? [...runs, run] : runs
}

/**
 * The relay's app API for the app of `options`: each call is one `POST` with the app's API key and answers how many
 * sockets it reached. A refusal throws a `RelayRefusal`; any other failure, such as a relay that is down, an `Error`.
 * Every command is idempotent, so a caller may send it again. A members command goes as several, each within
 * `membersBytes` of user ids.
 */
export const relayClient = (options: Pick<RealtimeRelaySettings, 'url' | 'app' | 'apiKey'>, fetcher: Fetch = fetch) => {
  const base = `${options.url.replace(/\/+$/, '')}/apps/${encodeURIComponent(options.app)}`
  const post = async (path: string, body: object) => {
    const response = await fetcher(`${base}/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${options.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const text = await response.text()
    if (response.status === 400 || response.status === 413) throw new RelayRefusal(response.status, `The relay refused ${path} (${response.status}): ${text}`)
    if (!response.ok) throw new Error(`The relay answered ${path} with ${response.status}`)
    return (JSON.parse(text) as { sockets: number }).sockets
  }
  return {
    send: async (command: RelayCommand) => {
      const { path, body } = commandRequest(command)
      if (command.kind === 'publish') return post(path, body)
      let sockets = 0
      for (const users of runsOf(command.users)) sockets += await post(path, { channel: command.channel, users })
      return sockets
    },
    /**
     * Adds sign-in sessions to a channel on the sockets they have open, or takes them out; `send: false` adds them to
     * receive only.
     */
    sessions: (kind: 'add' | 'remove', body: { channel: string; sessions: string[]; send?: false }) => post(kind === 'add' ? 'channels/add' : 'channels/remove', body),
    closeSession: (session: string) => post('sessions/close', { session }),
  }
}

export type RelayClient = ReturnType<typeof relayClient>
