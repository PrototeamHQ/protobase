import { membersParts } from './members-parts'
import { defaultRequestBytes, type RealtimeRelaySettings } from './relay-options'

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
 * The relay's app API for the app of `options`: each call is one `POST` with the app's API key and answers how many
 * sockets it reached. A refusal throws a `RelayRefusal`; any other failure, such as a relay that is down, an `Error`.
 * Every command is idempotent, so a caller may send it again. A members command goes as several, each request body
 * within the relay's request limit (`requestBytes`), as `relay.send` jobs already carry them; one of someone whose body
 * alone is over it goes whole, for the relay to refuse.
 */
export const relayClient = (options: Pick<RealtimeRelaySettings, 'url' | 'app' | 'apiKey' | 'requestBytes'>, fetcher: Fetch = fetch) => {
  const requestBytes = options.requestBytes ?? defaultRequestBytes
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
      for (const part of membersParts(command, requestBytes) ?? [command]) sockets += await post(path, commandRequest(part).body)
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
