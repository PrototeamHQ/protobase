---
title: AI
description: Fields and actions filled by a model, the assistant beside the admin, and MCP.
---

- [AI fields](/reference/ai/#ai-fields): A model fills a field from a prompt that uses the record's other fields, after each change.
- [AI actions](/reference/ai/#ai-actions): A button asks a model to write a field now, such as a suggested priority or a translation.
- [Assistant](/reference/assistant/): A chat beside the admin that answers questions about the app, reads its data and proposes changes for approval; a conversation and its approvals carry on on any instance serving the app.
- [Choice of model](/reference/assistant/#which-backend): The assistant runs on OpenRouter or any OpenAI-compatible endpoint, also a local one.
- [Assistant tools](/reference/assistant/#the-apps-own-tools): Your own tools for the assistant, acting on records as the user.
- [Assistant widgets](/reference/assistant/#widget-parts): A part of the chat that names a record and shows its fallback card, from last month's chat too.
- [Assistant backend of your own](/reference/assistant/#another-backend): The chat beside the admin talks to a backend elsewhere, with its own prompt and tools, built from the same pieces as the built-in one.
- [MCP server](/reference/mcp/#the-tools): AI clients connect to the app over MCP as the signed-in person: they list the resources in a small first call, describe one resource's fields when they need them, and find and read records within that person's access, soft-deleted ones too when asked.
- [MCP with a CLI token](/reference/mcp/#using-a-cli-token): Issue a bearer token from source or a built bundle to call the app's MCP tools with the user's permissions and the usual write approvals.
- [MCP read fields](/reference/mcp/#reading-only-what-is-needed): AI clients read only the fields they name, a plain list returns the columns of the app's table, and the server tells clients how to keep reads small.
- [MCP screens as text](/reference/mcp/#screens-as-text): AI clients read a list page or a record page as Markdown, as the person sees it at its address, such as its filters, first records, sections and related records.
- [MCP counts](/reference/mcp/#the-tools): AI clients count the records a filter finds, in all or per value of a field such as a status, without reading the records.
- [MCP instructions of your own](/reference/mcp/#the-apps-instructions): Your own text tells AI clients how to use the app's MCP endpoint when they connect, after the framework's advice on reading records.
- [MCP app icon](/reference/mcp/#the-apps-icon): AI clients show the app's own icon beside its name when someone adds its MCP endpoint.
- [MCP SQL for admins](/reference/mcp/#sql-for-admins): People with the `admin` or `ai` role run read-only SQL over MCP when you turn it on.
- [MCP writes](/reference/mcp/#writes): When turned on, for every resource or only those you list, AI clients create, update and delete records after the person approves each write; an approval counts once, on any instance serving the app.
- [Small MCP write results](/reference/mcp/#what-a-write-returns): A write over MCP returns the record's key, new ETag, the fields written and the read-only fields that changed, not the whole record; `fields` asks for more.
- [MCP writes without approval](/reference/mcp/#writes-without-approval): Roles you name, such as service accounts, write over MCP without being asked to approve each write; everyone else is still asked.
- [MCP comments](/reference/mcp/#comments): AI clients read a record's comments, and with MCP writes on add one after the person approves it.
- [MCP batch writes](/reference/mcp/#batch-writes): When MCP writes are on, AI clients make many creates, updates and deletes across resources in one transaction, after the person approves the batch.
- [MCP actions](/reference/mcp/#actions): AI clients find the actions a record offers, its updates, deletes, links, AI actions and flows, read the inputs each takes as JSON Schema, a flow's from its dialogs in the person's language, and with MCP writes on run one as the person after they approve it, its functions included, without a tool of the app's own per action.
- [Connected apps](/reference/auth/#oauth-for-mcp-clients): People allow an AI client to sign in, and disconnect it later.
- [MCP tools of your own](/reference/mcp/#the-apps-own-tools): `mcp/tools.ts` adds your own tools to the MCP endpoint, which AI clients call as the signed-in person, each change after the person approves it; a tool refuses as the built-in tools do, by throwing the API's problem.
- [MCP server for hosts](/reference/mcp/#building-on-it): A server with its own sign-in serves tools of its own over MCP on Protobase's server, without app records, each with its title, `_meta`, refusals and approvals.
- [MCP address](/reference/mcp/#connecting-a-client): Signed-in people find the app's MCP address on their account page, copy it or add it to Claude in one click.
