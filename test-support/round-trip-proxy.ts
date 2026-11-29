import net from 'node:net'

/**
 * A TCP proxy in front of the Postgres server at `target` that counts round trips: each time the client sends after
 * the server answered counts one. Answers come back `delayMs` late, so what a client sends without waiting arrives as
 * one burst. `url` is `target` through the proxy; `reset` starts the count over, such as after the login.
 */
export const openRoundTripProxy = async (target: string, delayMs = 20) => {
  const { hostname, port } = new URL(target)
  let trips = 0
  let answered = true
  const sockets = new Set<net.Socket>()
  const server = net.createServer((client) => {
    const upstream = net.connect(Number(port || 5432), hostname)
    sockets.add(client).add(upstream)
    client.on('data', (chunk) => {
      if (answered) trips += 1
      answered = false
      upstream.write(chunk)
    })
    upstream.on('data', (chunk) => {
      setTimeout(() => {
        answered = true
        if (!client.destroyed) client.write(chunk)
      }, delayMs)
    })
    const close = () => {
      client.destroy()
      upstream.destroy()
    }
    client.on('close', close).on('error', close)
    upstream.on('close', close).on('error', close)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = new URL(target)
  url.hostname = '127.0.0.1'
  url.port = String((server.address() as net.AddressInfo).port)
  return {
    url: url.toString(),
    trips: () => trips,
    reset: () => {
      trips = 0
    },
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
