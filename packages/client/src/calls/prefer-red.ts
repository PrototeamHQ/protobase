/** Sends sound with each packet's predecessor beside it (RED), where the browser can: a lost packet then arrives with the next. */
export const preferRed = (transceiver: RTCRtpTransceiver) => {
  const codecs = globalThis.RTCRtpSender?.getCapabilities?.('audio')?.codecs ?? []
  const red = codecs.filter((codec) => codec.mimeType.toLowerCase() === 'audio/red')
  if (!red.length) return
  try {
    transceiver.setCodecPreferences?.([...red, ...codecs.filter((codec) => !red.includes(codec))])
  } catch {
    // A browser can reject its own codec list. Keep the default order in that case.
  }
}

/** A browser can report the inner Opus codec. Check the same media section on both sides. */
export const incomingRed = (remote: string, local: string) => {
  const ours = local.split(/(?=^m=)/m)
  return remote.split(/(?=^m=)/m).some((section, index) =>
    /^m=audio (?!0 )\S+ \S+ (\d+)\b[^]*?^a=rtpmap:\1 red\//im.test(section) &&
    /^a=send(only|recv)$/m.test(section) && / red\//i.test(ours[index] ?? ''))
}
