---
title: API functions
description: Endpoints of your own beside the REST API, for work in one transaction, incoming webhooks and calls to other services.
---

- [API functions](/guides/api-functions/#a-first-function): Each file in `functions/` becomes an endpoint for signed-in callers, reloaded while you work.
- [Records as the caller](/guides/api-functions/#reading-and-writing-records-as-the-caller): Functions read and write records with the caller's access, validation and hooks.
- [Input checks](/guides/api-functions/#checking-input): A function's query parameters and request body are checked against zod, Valibot or other Standard Schemas before it runs and arrive typed, and `validate` checks any other input, such as a header, the same way.
- [Roles for functions](/guides/api-functions/#roles): A function can be limited to roles or a capability; in an app with roles, one with neither is open only to roles that hold everything.
- [Strong sign-in for functions](/guides/api-functions/#recent-strong-sign-in): A function can ask for a passkey or a second step in the last minutes, and a flow that calls it asks the person to confirm it's them, then calls again.
- [Public functions and webhooks](/guides/api-functions/#public-functions-and-webhooks): A function can be open to anyone, with helpers that check webhook signatures.
- [WebSockets](/guides/api-functions/#websockets): A function can accept a WebSocket, and the caller is checked again every minute.
- [TCP bridges](/reference/tcp-bridges/): A signed-in user's page reaches a TCP service on the app's private network, such as a server's console or a database, over a WebSocket, as an access rule the app writes allows, without a VPN client; a bridge token opens once, on any instance serving the app.
- [Functions in the API reference](/guides/api-functions/#in-the-api-reference): The OpenAPI document and `/api/docs` list the functions the caller may call, with the query parameters and body their schemas take.
- [Calling a function](/guides/api-functions/#calling-a-function): The typed client's `invoke` calls a function with the signed-in user's token, from an action or any page.
- [Work after the response](/guides/api-functions/#work-after-the-response): A function can answer at once and finish its work afterwards, which a graceful stop waits for.
- [Hono apps](/guides/api-functions/#hono-apps): A function with several routes can be a Hono app.
- [The organization's tables](/guides/api-functions/#the-organizations-tables): With organizations on, the `db` of functions, jobs and hooks, and sign-in's own queries, read and write the memberships, invitations and personal access tokens of one organization only, the caller's, and with organizations off after being on, the default organization's, unless the code opts out with `db.unscoped('<reason>')`; raw SQL names those tables through `scoped()` or `unscoped()`.
- [Transactions](/guides/api-functions/#transactions): `db.transaction([...])` sends query builders as one all-or-nothing transaction in one round trip, with a result per query.
- [Long queries](/guides/api-functions/#long-queries): A function or job that does bulk work may run queries for up to 30 seconds, on a connection kept for it, and functions and jobs always leave a connection to page requests.
