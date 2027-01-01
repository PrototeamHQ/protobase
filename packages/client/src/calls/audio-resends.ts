/** Only change Opus feedback. Keep the browser's video feedback and the payload numbers it chose. */
export const audioResends = (sdp: string, enabled: boolean, peer = false) =>
  sdp.split(/(?=^m=)/m).map((section) => {
    const opus = section.startsWith('m=audio') && /^a=rtpmap:(\d+) opus\//im.exec(section)
    if (!opus) return section
    const nack = `a=rtcp-fb:${opus[1]} nack\r\n`
    // On a peer's receive-only section we send, so accept their requests independently
    // of whether this side needs any packets resent.
    if (!enabled && !(peer && /^a=recvonly$/m.test(section))) return section.replace(nack, '')
    return section.includes(nack) ? section : section.replace(opus[0], nack + opus[0])
  }).join('')
