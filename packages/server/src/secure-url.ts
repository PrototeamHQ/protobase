const loopback = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Whether what is sent to the URL cannot be read on the way: https, or http to this machine, as in development. */
export const isSecureUrl = ({ protocol, hostname }: URL) => protocol === 'https:' || (protocol === 'http:' && loopback.has(hostname))
