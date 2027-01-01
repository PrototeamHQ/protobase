---
title: Events, webhooks and jobs
description: React to changes, send webhooks to other systems, run background and scheduled jobs, keep derived values and outside objects in step with records, and keep records in step with another system.
---

- [Events](/reference/events/#declaring-events): A resource declares named events, such as an order that was created or a status that changed.
- [Change capture](/reference/events/#how-changes-are-captured): Every change is captured in the database, in the same transaction, whoever made it.
- [Webhooks](/reference/webhooks/#subscription): Events are sent to a URL, an API function or your own code, filtered by event, condition and tenant.
- [Signed webhooks](/reference/webhooks/#what-a-receiver-gets): Deliveries are signed under the Standard Webhooks spec.
- [Delivery retries](/reference/webhooks/#delivery-and-retries): Each delivery is a background job of its own, so a slow receiver never holds back live updates or other deliveries; failed ones are retried for about three days.
- [Webhooks in the admin app](/reference/webhooks/#subscriptions-in-the-admin-app): Users create subscriptions, send test events and resend failures in the app.
- [Webhook delivery log](/reference/webhooks/#subscriptions-in-the-admin-app): Every try of the admin app's subscriptions, successes too, is kept for 30 days with its status and timing, when the app turns it on.
- [Background jobs](/reference/jobs/#enqueueing): Jobs are kept in the app's own Postgres and can be queued in the same transaction as a write, also from SQL.
- [Typed jobs](/reference/jobs/#typed-names-and-payloads): Code that queues a job, and the job itself, are checked against the names and arguments the config declares as they compile.
- [Retries](/reference/jobs/#failures): Failed jobs are retried with growing waits, and duplicates can be prevented with a key.
- [Ordered groups](/reference/jobs/#ordered-groups): Jobs in one group run one at a time, in order.
- [Recurring jobs](/reference/jobs/#recurring-jobs): Jobs run on a cron schedule in a chosen time zone.
- [Failed jobs page](/reference/jobs/#failed-jobs-page): Admins see jobs that failed for good and retry or delete them.
- [Worker process](/reference/jobs/#where-jobs-run): Jobs and event deliveries run beside the API, or in a worker process of their own from the same bundle.
- [Derived values](/reference/derived/): A TypeScript function's result stays current by itself; Protobase records what it read and recomputes it when that changes or when a time rule flips.
- [Effects](/reference/effects/): Outside objects such as DNS records stay in step with the records they belong to, in batches, retried per record, and removed once the record is gone, however it went.
- [Sync with outside systems](/reference/sync/): Records stay in step with those of another system, such as a CRM, both ways: everything is read once, then what changed and was deleted, with relations matched and each change in the history.
- [Sending changes back](/reference/sync/#sending-changes-back): What people change or make here goes to the other system right after the save, and waits while that does not answer.
- [Conflicts with the other system](/reference/sync/#when-both-sides-changed-a-field): When both sides changed a field, a rule per source, resource or field decides whose value stays, or a person does.
- [Settling a change on the record page](/reference/sync/#on-the-record-page): Whoever made a change that conflicts or was refused reads why at the field, compares both values and keeps one, and gets a notification that it waits for them.
- [People on both sides](/reference/sync/#people-on-both-sides): Someone with an account in both systems is one person: a change they made there is theirs in the history here, and the other way round.
- [Link back to a change](/reference/sync/#a-link-back-to-the-change): Each change sent can leave a link in the other system that opens it in the history here, without naming anyone there.
- [Sync issues and Sync log](/reference/sync/#sync-issues-and-sync-log): Admins see which syncs stopped and why, which rows and changes were not taken, and a log of it all.
- [Warning for a stopped sync](/reference/sync/#what-people-see): The sidebar and the list say that a sync with an outside system stopped, and the admins get one notification.
- [Jobs on hosts that sleep](/reference/jobs/#hosts-that-sleep): A host that stops idle apps can wake them when a job is due.
