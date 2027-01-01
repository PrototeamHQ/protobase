/** Sends sound with each packet's predecessor beside it (RED), where the browser can: a lost packet then arrives with the next. */
export const preferRed = (transceiver: RTCRtpTransceiver) => {
  const codecs = globalThis.RTCRtpReceiver?.getCapabilities?.('audio')?.codecs ?? []
  const red = codecs.filter((codec) => codec.mimeType.toLowerCase() === 'audio/red')
  if (red.length > 0) transceiver.setCodecPreferences?.([...red, ...codecs.filter((codec) => !red.includes(codec))])
}
