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
  input.switching = { track, senders: new Set(senders) }
  try {
    for (const sender of input.switching.senders) {
      await sender.replaceTrack(track)
      changed.push(sender)
    }
    input.track = track
  } catch (error) {
    await Promise.allSettled(changed.map((sender) => sender.replaceTrack(input.track)))
    throw error
  } finally {
    delete input.switching
  }
}
