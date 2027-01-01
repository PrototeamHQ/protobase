---
title: Calls
description: Audio and video calls between an app's users, through LiveKit or peer to peer, with Protobase deciding who is in a call and who hears whom.
---

- [Calls](/reference/calls/): Voice and video calls on any record, with screen sharing, a ready-made call view and ringing on any open page, and guest links that let someone from outside join one call.
- [Calls on conversation pages](/reference/ui-config/#calls): A configured conversation starts and joins its record's call from its header, and shows the call beside the messages, or above them at mobile width, with no component of your own.
- [Call block](/reference/blocks/#call): A layout places a record's call, with Start call, Join and the call view, as data, with no component of your own.
- [LiveKit](/reference/calls/#livekit): The media goes through a LiveKit server, self-hosted or LiveKit Cloud, which Protobase speaks to for each member.
- [Peer to peer](/reference/calls/#peer-to-peer): With no media server, the members' browsers send their media straight to each other, for small calls.
- [Admitting members](/reference/calls/#admitting-members): A function of your own admits the caller to a call with what they may send and whose tracks they hear.
- [Joining from the browser](/reference/calls/#joining-from-the-browser): `joinCall` from `@protobase/client/calls` sends the camera, microphone and screen in plain WebRTC, with no media library in the app.
- [Reconnecting](/reference/calls/#reconnecting): A call keeps its media through a deploy and resumes on any process serving the app. When a phone changes networks, the call finds a new media path automatically.
- [Sound and connection quality](/reference/calls/#sound-and-connection-quality): Choose the lowest delay or let the call request missing sound when recent loss and round-trip time warrant it.
- [Adaptive video](/reference/calls/#adaptive-video): The call fits video to each tile and pauses video nobody sees.
- [Switching devices](/reference/calls/#switching-devices): Switch microphones, cameras and supported speakers during a call, or let the call follow devices as they connect and disconnect.
