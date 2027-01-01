export type InputTrack = { track: MediaStreamTrack; switching?: { track: MediaStreamTrack; senders: Set<RTCRtpSender> } }

/** A mute during a device change applies to both inputs, even if a sender refuses the change. */
export const muteInput = (input: InputTrack, muted: boolean) => {
  input.track.enabled = !muted
  if (input.switching) input.switching.track.enabled = !muted
}

export const replaceInput = async (input: InputTrack | undefined, track: MediaStreamTrack, senders: RTCRtpSender[]) => {
  if (!input || track.kind !== input.track.kind) throw new Error('No matching published track')
  if (input.switching) throw new Error('Already switching this input')
  track.enabled = input.track.enabled
  const changed: RTCRtpSender[] = []
  // A peer that joins or reconnects during the switch adds its sender to this same set.
  const active = new Set(senders)
  input.switching = { track, senders: active }
  try {
    for (const sender of active) {
      try {
        await sender.replaceTrack(track)
        changed.push(sender)
      } catch (error) {
        if (active.has(sender)) throw error
      }
    }
    input.track = track
  } catch (error) {
    await Promise.allSettled(changed.filter((sender) => active.has(sender)).map((sender) => sender.replaceTrack(input.track)))
    throw error
  } finally {
    delete input.switching
  }
}
