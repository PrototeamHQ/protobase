---
title: Supabase Realtime
description: What a project moved from Supabase keeps for Realtime, which goes through the realtime relay.
---

The app serves no Realtime-compatible socket of its own: `/api/sb/realtime/v1` is gone. Realtime goes through the [realtime relay](/reference/realtime-relay/), as the admin app's own [live updates](/reference/live/) do.

## Moved projects

A project [moved from Supabase](/reference/cli/#import-supabase) keeps what its database needs for Realtime: [`.live()`](/reference/live/) on the tables of the `supabase_realtime` publication, `realtime.messages` with its row security policies, which authorized its private channels, and `realtime.send()` and `realtime.broadcast_changes()`, which broadcast from the database. The broadcasts these write wait in `realtime.messages`, where the serving process deletes those more than 48 hours old.
