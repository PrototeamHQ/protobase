# Changelog

The releases of Protobase that the release workflow cut with a release commit. Later releases are not listed here: each one's notes are in its [GitHub release](https://github.com/PrototeamHQ/protobase/releases) (see the [versioning page](https://docs.protobase.net/reference/versioning/)).

## Unreleased

### ⚠ BREAKING CHANGES

* **modules:** An enabled module recorded without settings takes its current defaults the next time you run
  `protobase migration`. To keep a different choice, set the option in `protobase.config.ts` before running the migration.

* **people:** Apps with their own sign-in and organizations off must declare `auth.people` to use shared relay channels,
  members fields and titles, status, or calls. Add the roles that should share those features, such as
  `auth: { people: ['staff'] }` for an app that defines the `staff` role. Apps with organizations on or a pinned organization
  already have their audience. With organizations off, a user view and any relay member channel or presence require
  `auth.schema` and `auth.users.accessChanges` naming the tables and columns that control access through the view.
  Run `protobase migration` and `protobase migrate` to install the relay access triggers.

* **auth:** OAuth client IDs starting with `host-client:` are reserved. If you use that prefix, change the ID in `auth.openIdProvider.clients` and in the client, then sign in again.

* **auth:** For people who hold several roles, pass `--role <role>` to `protobase token` and `protobase-serve token`, or set `role` in the options to `issueToken`. The commands prompt in a terminal. Noninteractive calls that omit the role now stop and list the choices.

* **auth:** The [provider device calls](https://docs.protobase.net/reference/mcp/#signing-in-a-device-through-a-provider) and `DeviceTokenOptions` are no longer exports of `@protobase/server`. Call `signInDevice`, `sendDeviceCode`, `verifyDeviceCode`, `chooseDeviceRole` and `issueDeviceToken` on `context.openIdProvider`. Drop the `auth` argument and the `userId`, `sessionId` and `connectionId` options. Pass `consentId` for an MCP connection in a protected function and omit it in a tool.

* **auth:** [MCP devices connected through a provider](https://docs.protobase.net/reference/mcp/#signing-in-a-device-through-a-provider) now keep a role of their own. Upgrade the app and provider together. Handle `choose-role` from both `signInDevice` and `verifyDeviceCode`. Show the labels in `roles` with `active` selected and call `context.openIdProvider.chooseDeviceRole(options, challenge, name)` with the chosen role name. Wait for `signed-in` before issuing access tokens. Restart pending sign-ins and reconnect devices without a saved role.

* **auth:** Apps with `auth.openIdProvider` need a migration before startup. A trigger queues [back-channel logout](https://docs.protobase.net/reference/auth/#back-channel-logout-to-the-origins) in the transaction that deletes the session. Run `protobase migration`, commit `protobase.snapshot.json` and run `protobase migrate` before serving the new version. This also installs the jobs schema for providers with no other jobs. Repeat these steps when turning the provider off or on. MCP alone needs no change.

* **auth:** Device lists and linked devices now use session ids as sign-out handles. Upgrade the client and server together. Custom account pages should pass the handle from `sessions()` to `revokeSession`. HTTP clients should send the listed `id` to `POST /api/auth/account/end-session`. Discard saved session tokens.

* **auth:** [Enabling MCP and OpenID together](https://docs.protobase.net/reference/auth/#serving-mcp-and-openid-together) gives each MCP connection a separate session and omits email and profile claims. If you already serve both, restart pending authorizations and reconnect each MCP client once with **Allow**. Existing browser-bound connections stop working. End all MCP connections before running any older version against the same auth store. Sign out the client under **Account → Devices** to end its access. When enabling both, first turn off `auth.oauth.api` and choose one `connectPage`. Then restart pending sign-ins and reconnect existing MCP clients. Metadata documents with `jwks_uri` are unsupported in this configuration. Use the signed subject to identify the user. Only apps serving both need to reconnect MCP clients.

* **mcp:** The app now fails to start if `auth.mcp.path` equals `auth.mcp.connectPage` or lies below it. To keep the endpoint, change `auth.mcp.connectPage` and serve the connect page at the new path in the UI. Alternatively, set `auth.mcp.path` to a separate path such as `/api/mcp` and reconnect clients to the new endpoint.

* **auth:** The API and MCP now check [token scopes](https://docs.protobase.net/reference/auth/#tokens-and-roles). Previously issued access JWTs get `401` for the rest of their lifetime (normally 15 minutes, up to 24 hours for host tokens). Reload the app, refresh MCP tokens or reconnect, and rerun `protobase token` for scripts. Existing OAuth API clients must register again and reconnect with `scope=api` and the API resource. Upgrade trusted source apps too. Custom hosts must replace `authenticate.forAudience(resource)` with `authenticate.forScope('mcp', resource)`. A valid token missing the requested scope now returns `403`.

* **mobile:** `release.json` is now the signed JSON binding. The live updater reads `Protobase-Release-Signature` from the same response and saves its lowercase hex value in `release.json.sig`. Rebuild and distribute the native app, then rebuild the signed bundle with `protobase build` and redeploy it with both release files. If the server sets `PROTOBASE_SHELL`, replace any shell directory from an older version with a matching new shell when upgrading the server. Custom hosts and proxies must send the contents of the redeployed `release.json.sig` as `Protobase-Release-Signature` on the matching `release.json` response and preserve the JSON bytes. Apps installed with the old updater take no more updates until they get a new binary.


* **layout:** `@form.<name>` reads the form's own state for `filled`, `answered`, `valid`, `dirty`, `sending`, `failed`, `sent`, `error`, `errors`, `has` and `ok` (see [Precise re-rendering with Protobase Blocks](https://docs.protobase.net/reference/state/)), so an input of a dialog or a page's `Form`, or a field a create page asks for, named one of them stops the server at startup, naming it. To upgrade: rename the input or field and each `{{@form.<name>}}` and `@form.<name>` that reads it.

* **layout:** a field named alone in a `when` or `Show` condition, such as `is_favorite`, now holds while the field is true and `NOT is_favorite` while it is not, in the browser, in what the server serves and in the page's text; before, the field alone never held and `NOT` it always did. The config now refuses as it loads a field named alone that is no boolean field, and a text or number that stands alone. To upgrade: compare each field that is no boolean and stands alone in a condition, such as `status = 'open'`, or test that it is set, such as `notes:*`. A boolean field named alone needs no change, but check that what its condition guards now shows where the field is true.

* **layout:** a `Link`'s `href` with a scheme other than `https:`, `http:`, `mailto:` and `tel:`, such as `sms:` or `myapp://`, stops the server at startup unless the config declares the scheme in `linkSchemes`, and an `href` a record fills with such a scheme, `javascript:` included, shows as text instead of a link. A `Link` may now take an `href` that is a path on the app's own origin, which loads in full in the same tab; one that a page or resource of the app holds stops startup, naming it. To upgrade: (1) add each other scheme your links use to `protobase.config.ts`, such as `linkSchemes: ['sms', 'myapp']`, written as its name alone in lower case; (2) give a link to a page of the app that startup names as `to`, an address. See [Link](https://docs.protobase.net/reference/blocks/#link) and [`linkSchemes`](https://docs.protobase.net/reference/config/admin-app/#linkschemes).

* **layout:** a condition that compares a path of the scope with a bare name, such as `@form.plan = free` or `@user.id = assignee_id`, stops the server at startup: the name is read as text, so one written for a field held for nobody. An `Action`'s `disable` and a field's change rule read the record's own fields, so one that counts records or reads through a relation, such as `notes.count > 0` or `plan.name = 'Pro'`, stops startup too, where it never held. To upgrade: (1) quote a text value, `@form.plan = 'free'`; (2) write a field first, `assignee_id = @user.id`; (3) move a count or a relation's field a disable or change rule reads to a lookup field or a reader field of the record, and read that.
* **server:** the DSN `/api/meta` gives the browser, `errorReporting.browser.dsn`, `PROTOBASE_BROWSER_SENTRY_DSN` or the server's when the browser has none, stops the server at startup when it holds a secret key, which every browser would get. To upgrade, copy the DSN without its secret part from the tracker's settings, or give the browser a DSN of its own.
* **cli:** `protobase dev --api <url>` refuses `--extend`, which merges config into an API it does not run. To upgrade, leave `--extend` out there, or run `protobase dev` with the API; `ios dev` and `android dev` with `--api` still take it for the native app.
* **server:** a view whose `title` is a reader field stops the server at startup: no list that points at the record can ask for that field, so its relation labels failed. To upgrade, derive the title from it with `.titleFrom((r) => r.<field>)` instead of `.title(...)`.
* **layout:** a `Link`'s `href` that names another site without its scheme, such as `//cdn.example/x`, stops the server at startup, as a link showed it as text. To upgrade, write it whole, such as `https://cdn.example/x`. An `href` whose `{{path}}` names what no record around the link has, such as `https://example.test/{{nope}}`, stops startup too, where the link kept the slot as written in its address: name a field the record has.
* **layout:** a flow dialog's `backTo` must name a dialog of a step before it in the same flow, and goes with `back`; a create page's `FileInput` takes no `failure`, `keepsPreview` or `readingText`, which only a page's `Form` draws by. Either stops the server at startup. To upgrade, fix the name `backTo` gives or add `back`, and leave those three props out of a create page.
* **cli:** `protobase serve` serves an app with a `mobile` section from its own shell too, `PROTOBASE_SHELL`'s or the installed `@protobase/ui`'s, as it serves any app, in place of the bundle's copy. Such an app takes no live update from a server with a shell of its own until that shell's folder carries a release: the server answers the folder's `release.json` with every file it names, or 404 without one, no longer the bundle's, which names the bundle's copy. Binaries keep the files they run meanwhile. To upgrade an app whose binaries update themselves (`mobile.publicKey`), serve the bundle's `public/` as it is at the origin they call, with the release `protobase build` signed, or ship their updates as store releases. A server without a shell of its own serves the bundle's release as before.
* **ui:** apps no longer ship client code. `protobase.ui.tsx`, `defineUi`, `definePlugin`, `uiFromModule`, `mergeUi`, the client plugin build, loader and manifest (`protobase build-plugin`, `plugin.json`, the bundle manifest's `plugins` and its shell's `pluginApi`), `options.plugins`, `PROTOBASE_PLUGINS` and `PROTOBASE_PLUGINS_BEFORE_SIGN_IN`, `component()` for app React, `d.custom`, `l.custom`, `.record({ component })`, card components (`d.cards(fields, { card: component })`), app field types, `fileViewers`, `a.action` handlers and `i.custom` inputs, title rules other than `members`, marks hooks, the `presence` hook, the `shell` slots (`actions`, `rightPanel`, `logo`, `bell`), `beforeSignIn`, `dropRules` and `boardDrops`, `@protobase/ui`'s exports apps used (it exports only `App`, the sign-in page's pieces, the connect guard and the shell's events, so no longer `useTranslation`) and its `unstable/*` entry, `GET /api/meta/texts/{namespace}` and the client's `texts()`, and the packages `@protobase/pdf-viewer` and `@protobase/image-viewer` are removed. A tree's `className` takes only the classes of the shell's own stylesheet, and the server stops at startup on any other, naming the class, the tree and the element. `drag.rule` names an API function that answers `{ index, reason? }` for `{ key, keys, index }`, and `drag.board: { calls: { <column>: { call, undo? } } }` replaces a board drop's name, each column's function called with `{ key, to }`. To upgrade: (1) list what moves with `grep -rnE "component\(|d\.custom|l\.custom|i\.custom|\.record\(\{ *component|a\.action\(|\.widget\(|titleFrom\('|marks: '|dropRules|boardDrops|beforeSignIn|fileViewers|definePlugin|defineUi|plugins:" config protobase.ui.tsx protobase.config.ts`; (2) move each custom component to a named `tree()` of blocks, and a heavy interactive visual to a `frame()` element; (3) move each card component to `d.cards(fields, { card: <tree> })`; (4) move each `d.custom` to a built-in display or `d.frame`, and each `l.custom` to `l.blocks(<tree>)`; (5) move each `.record({ component })` to `view.recordPage(...)` or `.record({ focus: true, tree: <FocusPage>… })`; (6) move each field type to a built-in format, relation `choices({ filter })` or a frame element with `needs: 'form'`, and each file viewer to the built-in viewers or a frame element with `needs: 'file'`; (7) move each `a.action` handler to `a.update`, `a.create`, `a.remove`, `a.link` (`mailto:` included) or `a.flow` with `call` and `go` steps, its code to an API function, and each `i.custom` input to a built-in input; (8) move title rules to `.titleFrom((r) => r.<reader field>)` and marks hooks to `nav.recent.marks: { strong, count, label, person }` of reader fields (`.reader()`); (9) move each drop rule to an API function named by `drag.rule`, and each board drop to `drag.board: { calls }`; (10) move `shell` slots to `shell({ topBar, banner, actions })` trees and `beforeSignIn` to `shell({ signIn: { prefill, redeem } })`; (11) move each client plugin to a `defineServerPlugin(...)` module listed in `serverPlugins` or `PROTOBASE_SERVER_PLUGINS`; (12) replace each class of a tree the shell's stylesheet does not have, as startup names them; (13) delete `protobase.ui.tsx` and its components, and drop `@protobase/pdf-viewer` and `@protobase/image-viewer` from `package.json`. (14) read the messages a tree shows from `/api/meta`'s `texts`, which names those its trees use, where `GET /api/meta/texts/{namespace}` or `texts()` read a whole namespace; no route serves one any more. See [Moving off client code](https://docs.protobase.net/guides/plugin-build/).

* **layout:** the related-record blocks take names that say what each does instead of react-admin's names, in layouts, typed layouts, documents (`@protobase/documents`) and mail templates: `ReferenceManyField` is now `RelatedList`, `ReferenceArrayField` is `LinkedRecords`, `ReferenceField` is `LinkedRecord`, `ArrayField` is `FieldItems` and `RecordsIterator` is `RecordRepeater`, with the same props and behaviour, and their prop types follow, such as `ReferenceManyFieldProps` becoming `RelatedListProps`. A layout, document or template that still names an old block fails its typecheck, and fails as it loads, naming the block. To upgrade: (1) rename each block in imports and in JSX or calls, `<ReferenceManyField>` to `<RelatedList>`, `<ReferenceArrayField>` to `<LinkedRecords>`, `<ReferenceField>` to `<LinkedRecord>`, `<ArrayField>` to `<FieldItems>` and `<RecordsIterator>` to `<RecordRepeater>`, renaming `ReferenceArrayField` before `ArrayField`; `grep -rnE 'Reference(Many|Array)?Field|ArrayField|RecordsIterator' config` lists them; (2) rename the same block types where code builds a tree as data, such as `{ type: 'ReferenceManyField' }`, or reads one from `/meta`. See [Related records](https://docs.protobase.net/reference/layouts/#related-records).

* **server:** the Supabase-compatible API at `/api/sb` is off until the config turns it on with `supabaseApi`: API keys alone, in `apiKeys` or `PROTOBASE_PUBLISHABLE_KEY` and `PROTOBASE_SECRET_KEY`, no longer serve `from()`, `rpc()`, Realtime, Storage, Auth (`/api/sb/auth/v1`) or the functions with `supabase: true`. While it is off, every request under `/api/sb` answers `404` naming the setting, and a function with `supabase: true` stops the app at start. `rpc()` now calls only the functions of the `public` schema that `supabaseApi.rpc` names, and any other name answers `404` `PGRST202`, as a function that does not exist. With the API on, the app needs the `function_privileges` schema module, which revokes `EXECUTE` from `PUBLIC` on the `public` schema's functions the app's role owns and from that role's default privileges, so `protobase migrate` must run as the role that owns the app's functions (run as another role, it changes none of them), so a function of the app's role called through `rpc()` needs `EXECUTE` for `anon` or `authenticated`, by a grant to them or to a role they are members of. A function another role owns keeps that role's privileges and defaults, which may still give `PUBLIC` `EXECUTE`: check what a role may run with `has_function_privilege('anon', 'public.<name>(<argument types>)', 'execute')`. To upgrade an app that uses `/api/sb`: (1) add `supabaseApi: { rpc: ['function_a', 'function_b'] }` to `protobase.config.ts`, listing each function its supabase-js code calls with `rpc()`, or `supabaseApi: true` when it calls none; (2) run `protobase migration`, which records the module's step in `protobase.snapshot.json`, and commit it; (3) add a migration with `grant execute on function public.<name>(<argument types>) to anon, authenticated;` for each function of the app's role in `public` the roles relied on `PUBLIC` for, extension functions included: those `rpc()` calls, and those an RLS policy, a view, a column default or another function calls as them, which `rpc` need not list; grant it in the same way to any other role that called it only through `PUBLIC`, such as a reporting role, and to no role that did not; (4) run `protobase migrate` before the new version serves. An app that does not use `/api/sb` needs nothing. See [Turning it on](https://docs.protobase.net/reference/supabase-rest/#turning-it-on).

* **server:** an app the realtime relay serves needs the `live_access` schema module, the table `relay.live_access` that holds the live tokens' access id, which `migrate` records anew when the config module changed, ending the live tokens given under the config before. Its server refuses to start until the database's record of migrations has the module's step, and gives no live token until `migrate` recorded an id, so its pages read their lists again on a poll instead. The relay needs v0.2.4 or later, and its changes service v0.1.11 or later. To upgrade: (1) run `protobase migration`, which records the module's step in `protobase.snapshot.json`; (2) commit `protobase.snapshot.json`; (3) run `protobase migrate`, or the runtime's `migrate <bundle>` of the new build, which applies the step and records the access id; (4) start the server again, with the relay v0.2.4 or later and its changes service v0.1.11 or later, whose `--migrate` makes `changes.revocations`.

* **server:** `auth.personalMail: []` now turns personal mail on with no provider to link: the sign-in store gets the `mail_senders` module's tables, the From address endpoints answer, and sending from someone's own mailbox fails with a new `not_configured` problem (`409`, `urn:protobase:problem:personal-mail-not-configured`), which the admin app shows without a connect button. Before, `[]` was the same as leaving it out. Leaving it out still keeps personal mail off, and naming a provider still needs its sign-in provider in `socialProviders`. To upgrade an app that writes `personalMail: []`: run `protobase migration`, which records the module's steps in `protobase.snapshot.json`, then `protobase migrate` before the new version serves; or remove `personalMail` to keep it off. See [`auth.personalMail`](https://docs.protobase.net/reference/config/sign-in/#authpersonalmail).

* **cli:** Protobase no longer handles the migration files an earlier Protobase wrote into `db/migrations`, such as `NNN_auth.sql`, `NNN_jobs.sql`, `NNN_limits.sql` and `NNN_baseline.sql`. `protobase auth migration` is gone: `protobase migration` records the sign-in store's steps and `protobase migrate` applies them. `import supabase` and the Supabase conversion of `create protobase` no longer delete those files, only a `protobase.snapshot.json` that records the sign-in store, and the import records Better Auth's tables in the snapshot instead of writing an auth migration. `migrate` reads a row of the record of migrations without decisions, as those files inserted, as one that decided nothing. A snapshot that ends at, or comes after, a file the project no longer has is no longer refused while no file states the framework's model. To upgrade an app that still has such files: delete them (each one Protobase wrote, whose first line says it was written by `protobase migration`, `protobase auth migration` or `protobase migration baseline`, or is `-- protobase:id` without `-- protobase:custom` among its first lines), run `protobase migration`, then `protobase migrate`. An app without `protobase.snapshot.json` describes its database first, with `protobase migration baseline` against the database with those migrations applied, then applies that with `protobase migrate`.

* **cli:** the sign-in tables' steps no longer go into the app's `db/migrations` either: `protobase migration` records them in `protobase.snapshot.json` with the built-in schemas' steps, and `protobase migrate` and the runtime's `migrate <bundle>` apply them, with each sign-in module's keep, archive or delete choice and the default organization as the snapshot records them. `protobase migration` now writes a file only for the app's own compared parts, and the Supabase conversion of `create protobase` records Better Auth's tables in the snapshot too. To upgrade, run `protobase migration` with the new version and commit `protobase.snapshot.json`, then apply with `protobase migrate`. The rows a sign-in step's check refuses, such as two accounts with one provider and account id at `auth` step 2, are fixed before that `protobase migrate`, in a migration applied on the release before or with statements run against the database, not in a migration written before the step as its message says, which now runs after it. See [Migrations](https://docs.protobase.net/reference/auth/#migrations).

* **cli:** the steps of Protobase's built-in schemas, such as the jobs, rollups and change capture schemas, no longer go into the app's `db/migrations`: `protobase migration` records them in `protobase.snapshot.json`, `protobase migrate` and the runtime's `migrate <bundle>` apply them after the migrations that state the framework's model, in one transaction with the migrations after those, each `.after.sql` once it commits, and `migration drop` is gone. A migration with `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT` or another statement that cannot run in a transaction is refused, naming the file: move what must run outside the transaction to its `.after.sql`. To upgrade, run `protobase migration`, commit `protobase.snapshot.json` with any migration it writes, and apply with `protobase migrate` or the runtime's `migrate` instead of another migration runner, after recording each file another runner applied, which `migrate` would otherwise apply again, with what an earlier `protobase migrate` recorded in `public.schema_migrations`, which `migrate` copies only into a `migrations.applied` it makes itself: `create schema if not exists migrations; do $$ begin if to_regclass('migrations.applied') is null then create table migrations.applied (name text primary key, applied_at timestamptz not null default now()); if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'schema_migrations' and column_name in ('name', 'applied_at')) = 2 then insert into migrations.applied (name, applied_at) select name, applied_at from public.schema_migrations; end if; end if; end $$; insert into migrations.applied (name) values ('<file>.sql') on conflict do nothing;`. An app only an earlier `protobase migrate` applied needs no record: the first `migrate` copies its own. See [`migrate`](https://docs.protobase.net/reference/cli/#migrate) and [`migration`](https://docs.protobase.net/reference/cli/#migration).

* **server:** the From address check against one fixed mail check service is replaced by verifiers the app plugs in: `PROTOBASE_MAIL_CHECK_URL`, `mailCheckSecret` and `mailCheckHeaders` are gone, and so are `POST /api/auth/account/mail-senders/check` and `check-result` and the list's `checks`. The account page now verifies an address with `POST .../mail-senders/verify { id }`, the list says `verifiers`, and each address lists its latest `verifications`. The auth store gets the table `mail_sender_verification`. To upgrade: (1) run `protobase migration`, which records the new sign-in step in `protobase.snapshot.json`, then `protobase migrate` before the new version serves; (2) remove `PROTOBASE_MAIL_CHECK_URL` from the environment; (3) a service that took the signed calls of the mail check service becomes a `SenderAddressVerifier`, added with `add_verifier` from a `senderVerifiers` hook in `auth/hooks.ts`, which settles verifications by `check` or by a report to `POST /api/auth/mail-sender-verifications/report` with the verification's secret; (4) a client that called `checkMailSender` or `mailSenderCheckResult` calls `verifyMailSender(id)` and reads `verifications` from `mailSenders()`. See [Verifying a From address](https://docs.protobase.net/reference/email/#verifying-a-from-address).

* **server:** a send from someone's own mailbox names a From address record instead of an address: `personalMail.send({ from })` is now `personalMail.send({ sender_address_id })`, and the message goes out through that record's own mailbox connection. A `from` or `sender` key, or a `From` header, rejects. `personalMail.sender(address)` answers the record with its `id` and `state`, and `senders()` each with both. Sending refuses an address Gmail does not list (`sender_address_failed`), one awaiting confirmation (`sender_address_pending`) and one on no connection (`sender_address_detached`), with a `409`. An unknown or someone else's id answers `404`. To upgrade: (1) run `protobase migration`, which records the new sign-in step in `protobase.snapshot.json`, then `protobase migrate` before the new version serves. The step puts each From address entered before on its owner's Gmail connection when they have exactly one, and leaves others on none; such people remove the address and add it again on the account page. (2) Replace each `personalMail.send({ from: address, ... })` with `const sender = await personalMail.sender(address)` and `personalMail.send({ sender_address_id: sender.id, ... })`, and pass a `PersonalMail` stub's `refresh` in tests that build one. `grep -rn "send({ from" functions config` lists them. (3) Optionally add `{ provider: 'gmail', scopes: [gmailSettingsScope] }` to `auth.personalMail`, and the scope to the Google client's consent screen, so Gmail says which addresses it really sends from. See [From addresses](https://docs.protobase.net/reference/email/#from-addresses).

* **server:** a `mail_feedback` complaint may leave `recipient` empty when the report hides who complained, as some mailbox providers' spam reports do, and then names the message it is about in `message_id`; the `protobase` feedback endpoint takes such a complaint, while a bounce still needs its recipient. A handler of `mail_feedback.complained` that reads `recipient` as always set breaks on it, and `protobase serve` refuses to start until the table takes it. To upgrade: (1) run `protobase migration`, which records the `mail_feedback` step in `protobase.snapshot.json`, then `protobase migrate` before the new version serves; the step lets `recipient` be NULL and replaces the unique index `feedback_provider_event_recipient` with `feedback_provider_event_recipient_once`; (2) in each handler of `mail_feedback.complained`, a workflow, a subscription or your own code, handle a missing `recipient` by matching `message_id` to the `messageId` that `mail.send` resolved to and you stored with the mail, and take that mail's recipient as the address to stop mailing; a complaint about mail sent before you stored its id, or sent by a mailer that resolved to `{}`, matches no mail, so the handler cannot tell who complained and can only leave it to the admins under **Mail feedback**: [store each message id](https://docs.protobase.net/reference/email/#message-id) so new mail matches; (3) treat `recipient` as `string | null` where you read `mail_feedback` records. See [Bounces and complaints](https://docs.protobase.net/reference/email/#bounces-and-complaints).

* **server:** further platform sign-in providers in the environment are named by their id instead of numbered: `PROTOBASE_SIGN_IN_2_ISSUER` with `PROTOBASE_SIGN_IN_2_PROVIDER=phone` is now `PROTOBASE_SIGN_IN_PHONE_ISSUER`, the id in upper case with `_` for `-`, so the order of the variables no longer matters; a numbered variable stops the server at startup, naming it. The unnamed `PROTOBASE_SIGN_IN_*` provider is unchanged. To upgrade: (1) for each numbered set, `env | grep '^PROTOBASE_SIGN_IN_[0-9]'` lists them, take its `_PROVIDER` value as the id and rename each of its variables from `PROTOBASE_SIGN_IN_<n>_<PART>` to `PROTOBASE_SIGN_IN_<ID>_<PART>`; (2) drop its `_PROVIDER` variable, which the name now gives; (3) a numbered set without `_PROVIDER` had the id `oidc`, so it becomes `PROTOBASE_SIGN_IN_OIDC_*`. The providers come in order of their id after the unnamed one. See [More than one provider](https://docs.protobase.net/reference/auth/#more-than-one-provider).

* **layout:** `Graph` is a built-in block of `@protobase/layout`, and the `@protobase/graph` plugin is gone: it is no longer published, and an app that still attaches it fails to build. A custom component named `Graph` is refused as the config loads, since the name is a built-in block's. To upgrade: (1) remove `@protobase/graph` from `package.json` and run the install; (2) remove `graph` from `defineUi({ extends: [...] })` in `protobase.ui.tsx`, and the `import graph from '@protobase/graph'`; (3) import `Graph` from `@protobase/layout` instead of `@protobase/graph/layout`; its props keep their names and meaning; (4) write `graph({ fallback: <Image function="map" /> })` as `<Graph fallback={<Image function="map" />} ... />`; (5) remove `forms: { Graph: graphText }` from `pageText` and `renderText`, as the text form is built in; (6) rename a custom component of your own called `Graph`, here and in `protobase.ui.tsx`. See [Graph](https://docs.protobase.net/reference/blocks/#graph).

* **layout:** a `Graph` lays out with a new layout engine, so the same records draw a different picture than before, still the same one each time; a nodes resource whose key has several fields now stops the server at startup instead of failing in the browser, and so does a field the graph names that its resource does not have. To upgrade: (1) update a screenshot test that pins the graph's old picture; (2) give a graph a resource, or a view, whose key is one field; (3) fix each field the startup check names. See [Graph](https://docs.protobase.net/reference/blocks/#graph).

* **layout:** a layout block's `sort` is a list of fields, each with `asc` or `desc` if it likes, instead of AIP-132 text, and the list blocks (`ReferenceManyField`, `ReferenceArrayField`) no longer take react-admin's `{ field, order }` sort or `{ field: value }` filter objects; each now fails as the layout loads, naming the block. To upgrade: (1) write `sort="due_at asc, total desc"` as `sort={['due_at asc', 'total desc']}` on every block, `grep -rn 'sort="' config` lists them; (2) write `sort={{ field: 'claimed_at', order: 'DESC' }}` as `sort={['claimed_at desc']}`; (3) write `filter={{ status: 'open' }}` as `filter="status = 'open'"`, or `filter={(f) => f.status.eq('open')}` in a layout file. See [Data](https://docs.protobase.net/reference/layouts/#data).

* **layout:** a `Show`'s or a `Match`'s `when`, and a record page's section `when`, that calls a function a condition cannot evaluate, such as `regex()` or `related()`, now fails as the server starts instead of never holding in the browser; `now()` and `now() ± <duration>` now evaluate. To upgrade: move such a test into the `filter` of the block that reads those records, which the API evaluates, such as `<Show when="open.count > 0">` over a `Table filter="regex(title, '^A')"`. See [Conditions](https://docs.protobase.net/reference/layouts/#conditions).

* **layout:** a block's `title`, `description`, `label` and `empty` may be a `<Trans>` element as well as text, so the `title` of a `PageModel` from `page()` whose title is a `<Trans>` is its key until `/meta` translates it, and code that reads a block's text props from `/meta` or the tree, such as a custom component's, must allow an element there: `typeof node.props.title === 'string' ? node.props.title : ...`. Trees with text titles need no change. See [Texts in the reader's language](https://docs.protobase.net/reference/layouts/#texts-in-the-readers-language).

* **cli:** `protobase types`, `dev` and `build` write `.protobase/register.d.ts` and an `include` in `.protobase/tsconfig.json` for a project with `config/index.ts`, so `tsc` now checks the layouts' resource names, columns, sorts and fields against the app, and a layout that named a missing one now fails the typecheck where it type-checked before. A layout tree exported bare from `config/index.ts`, `export const tree = layout(...)`, fails with "implicitly has type 'any' because it ... is referenced directly or indirectly in its own initializer". To upgrade: (1) fix each name `tsc` reports; (2) wrap a bare exported tree in `page(...)` or a view, or stop exporting it; (3) where the project's `tsconfig.json` has an `include` of its own, add `".protobase/register.d.ts"` to it. See [`types`](https://docs.protobase.net/reference/cli/#types).

* **layout:** `Field` names its field with `source`, as react-admin's fields do, instead of `name`; a `Field` with `name` now fails as the layout loads with `unknown prop "name"`. The `TextField` type of `@protobase/layout`, a field's label and value labels in `renderText`'s `fields`, is now `TextFieldLabels`, as `TextField` is a block. To upgrade: (1) rename `name=` to `source=` on every `Field`, such as `<Field source="plan.name" label="Plan" />` or `Field({ source: 'total' })`; `grep -rn '<Field name=\|Field({ name' config` lists them; (2) import `type TextFieldLabels` where you imported `type TextField` from `@protobase/layout`. See [Field](https://docs.protobase.net/reference/blocks/#field).

* **schema:** a placeholder is written with double braces: `{{field}}` instead of `{field}`, in link, row-button and `recordOpens`/`createOpens` addresses, button labels, hrefs and `{{host}}`, an update's `set` answers, a url field's link text and AI prompts. A single-brace `{field}` is now plain text. To upgrade: write `{{x}}` wherever you wrote `{x}` in those places, such as `key: '{{order_id}}'`, `href: '{{website}}'`, `label: 'View on {{host}}'`, `set: { answer: '{{answer}}' }` and `prompt: 'Sum up {{title}}'`; `grep -rnE '(^|[^{])\{[A-Za-z_][A-Za-z0-9_]*\}' config` lists the single-brace placeholders, at the start of a string or inside one, to check and rewrite. See [Paths and scopes](https://docs.protobase.net/reference/layouts/#paths-and-scopes).

* **ui:** `l.section(title, fields, { width: 'page' })` is gone, with the page-wide section it drew. To upgrade: (1) remove `width: 'page'` from the section, which then stands in the main column as any section; (2) for a field that should fill the page, such as a graph, make it the record page's surface with `.record((r) => ({ surface: r.<field> }))` and keep the rest of the layout, which stays as the form at `?standard=true`. See [Focus pages](https://docs.protobase.net/reference/ui-config/#focus-pages).

* **server:** `auth.tables` names the sign-in store's tables and columns, so `auth.users.table` and `auth.users.columns` are gone: a config that still sets them fails its typecheck and the JSON Schema, and one that nothing checks reads the built-in `user` table, with its built-in columns, once it starts. To upgrade, before the new version starts: (1) move `auth.users.table` to `auth.tables.user.name`; (2) move `auth.users.columns` to `auth.tables.user.columns`, with the same column keys, such as `users: { table: 'users', columns: { role: 'app_role' } }` becoming `tables: { user: { name: 'users', columns: { role: 'app_role' } } }`; (3) keep `metadata`, `keyTable` and `guardedSchemas` under `auth.users`. The database keeps its names, so no SQL rename is needed. See [Table and column names](https://docs.protobase.net/reference/auth/#table-and-column-names).

* **schema:** a view model's `recordOpens` is a list of addresses, the first the record fits opening in place of its page, instead of one address; `.recordOpens(to)` still takes one address, so views need no change. Code that reads `view.recordOpens` from `/meta` or `@protobase/schema`, such as a custom component's, breaks where it reads one address. To upgrade: read it as a list, such as `view.recordOpens?.[0]` where it read `view.recordOpens`, or pick the first the record fits as the record page does. See [Open elsewhere](https://docs.protobase.net/reference/ui-config/#open-elsewhere).

* **schema:** `RecordPageModel`, a view's `record`, is now either `{ component, focus? }` or `{ surface }`, as `.record((r) => ({ surface: r.field }))` makes a focus page. Code that reads `view.record.component` from `/meta` or `@protobase/schema` must narrow it first: `if (view.record && 'component' in view.record) ...`. Views written with `.record({ component })` need no change. See [Focus pages](https://docs.protobase.net/reference/ui-config/#focus-pages).

* **workflows:** runs keep only a checkpoint of each scope in the database and every step in a JSONL trace in the app's `private` file provider, so the `workflow_steps` resource is gone, and a run's input and each value a step keeps are at most 256 KiB as JSON. A run that is queued, running or waiting when the new version starts has no checkpoint, so it starts again from its first state and repeats the writes it made, such as a mail sent, and a run that failed before cannot be re-run from where it stopped. `workflow_runs.read` now reads every step's input and output through the run's trace. To upgrade: (1) let every run end before the new version serves, by turning off the workflows' triggers and starting no run until none is queued, running or waiting, (2) run `protobase migration`, then `protobase migrate`, (3) give the app a files secret (`secret`, `files.secret`, `PROTOBASE_FILES_SECRET` or `PROTOBASE_SECRET`), or set `workflows.trace` to `"none"`, (4) read a run's steps from its trace instead of `workflow_steps`, and give a role that reads runs but not their steps a field list without `trace_file`, such as `{ 'workflow_runs.read': ['id', 'workflow_id', 'status'] }`, (5) pass data over 256 KiB as a file or a stored object's reference, then turn the triggers on again. See [Traces](https://docs.protobase.net/reference/workflows/#traces).

* **workflows:** a save no longer goes live. It makes a new version and leaves `enabled_version` where it is, so a change can be test-run first, and setting `enabled_version` to any saved version publishes it, which an older one goes back to. A run started with no `version` runs the published version, or the one saved last on a workflow that is off; a re-run, a replay and `run_workflow` over MCP run the one saved last. To upgrade: (1) run `protobase migration`, (2) run `protobase migrate` before the new version serves, (3) wherever code saves an enabled workflow and expects it live, such as a seed or a deploy script, also send `PATCH /api/v1/workflows/<id>` with `{ "enabled_version": <the version the save returned> }`, or `enable_workflow` over MCP, (4) wherever code starts a run with `POST /api/v1/workflow_runs` and expects the version saved last on a published workflow, send its `version` too. Workflows already enabled stay enabled on the version they are on. See [Turning a trigger on](https://docs.protobase.net/reference/workflows/#turning-a-trigger-on).

* **config:** `protobase.config.ts` is one object of data from `defineConfig` in the new `@protobase/config` package, or the same object as `protobase.config.json`. The project's code is found by its path (`jobs/<name>.ts`, `hooks/<name>.ts`, `auth/hooks.ts`, `config/roles.ts`, ...) instead of being imported by the config, and `createAuth`, `betterAuthAuthenticator`, `appPool`, `localFiles`, `s3Files`, `defineConfig` and `mergeConfig` leave `@protobase/server`. The old shape is not read any more, and `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` and `TRUSTED_ORIGINS` become `PROTOBASE_URL`, `PROTOBASE_SECRET` and `PROTOBASE_TRUSTED_ORIGINS`. See [protobase.config.ts](https://docs.protobase.net/reference/config/).

* **client:** `invoke` resolves to a `Blob` when the function answers a type other than JSON or `text/*`, such as `application/pdf`, instead of reading it as text. A function sends a file as a plain `Response` with its content type, and the caller gets its bytes and `type`. See [Calling a function](https://docs.protobase.net/guides/api-functions/#calling-a-function).

### Features

* **schema:** [Extend a resource](https://docs.protobase.net/reference/app-modules/#extend-a-resource) with fields, buttons and related lists from your app or from a module that links it to another.

* **auth:** Personal access tokens now identify the same client at the API and MCP. They keep live queries, live-only relay tickets and API lists across memberships.

* **auth:** Identify a script at the API and MCP with `--client "Import script"` on either token command or `client` in `issueToken`. MCP write approvals stay with the individual token.

- Manage app module selections with the CLI and eject installed source to customize it.

- Select typed app modules from packages or local folders, record their migrations, and customize them from a local copy.

* **schema:** `.prepare((values, context) => values)` on a resource fills in or rewrites a create's or update's values on the server before they are written, inside the write's transaction, on every path through the resources: REST, batch writes, MCP, public forms and the assistant; the PostgREST-compatible API writes tables without it. It may set `.readOnly()` fields, such as a generated key, so a `not null` column only the server makes can be created through the standard `POST`, and it refuses a write with a `FieldIssue`, answered `422` with the field named. See [Preparing a record](https://docs.protobase.net/reference/data-config/#preparing-a-record).
* **layout:** the built-in `Graph` block draws records as nodes and edges: `node={(service) => ...}` draws each node's own contents inside its record, compiled to one template; edges take `edgeLabel`, `edgeStatus` (a colour per value) and `animated`, `dashed` and `dotted` conditions of their fields; `layout="layered"` (with `direction`) or `"force"` lays it out in a worker, each `group` a region; `x` and `y` place nodes at stored positions; `filter` and `edgeFilter` pick what it shows; and in a typed layout every name is typed by its resource. See [Graph](https://docs.protobase.net/reference/blocks/#graph).
* **server:** email templates: `defineTemplate({ name, texts, subject, preview, schema, headers, body })` writes an email in mail blocks (`Text`, `Trans`, `Button`, `Link`, `Image`, `Divider`, `Show`, `ArrayField` and the like) with its typed data in hand, as a typed layout is, its texts in each of its languages; `send(to, data, { locale })` picks the closest language, a Standard Schema such as zod's checks the data, and without one the data's schema is derived from what it reads. Export it from `config/index.ts`. See [Templates](https://docs.protobase.net/reference/email/#templates).
* **workflows:** the step `app:mail.template`, Send email, sends one of the app's templates, with a pin for each field of its data and its language, fails `Mail.InvalidData` naming each path the template's schema refuses, and answers `{ message_id, locale }`; `list_workflow_types` lists the app's templates. See [app:mail.template](https://docs.protobase.net/reference/workflows/#appmailtemplate).
* **server:** Protobase's own mails, the sign-in, sign-up, two-factor, password, invitation, staff sign-in and mention mails, come in English and Dutch: in the app's `locale`, else the language the request accepts, else English. See [Protobase's own mail](https://docs.protobase.net/reference/email/#protobases-own-mail).
* **layout:** typed layouts: `layout(({ resources }) => ...)` and `recordLayout('tasks', ({ data }) => ...)` build a page's or a record page's tree once as the config loads, with `data.title` as `{{title}}`, `@root` and `../` written for records further out, and `resources.invoices.count` as a condition; a filter takes the condition builder's arrow, `(f) => f.status.eq('open').and(f.due_at.lt(now().plus('7d')))`, and `when` its condition; `RecordCard`, `CardRow`, `ReferenceField` and `RecordsIterator` take a function of their record as their children. See [Typed layouts](https://docs.protobase.net/reference/layouts/#typed-layouts).
* **layout:** the app's own texts in the reader's language: `translations({ en, nl })` from `config/index.ts`, one JSON tree of ICU messages per language, and `<Trans i18nKey values components />` wherever text goes; `/meta` serves the reader's language with only the messages their pages name, translates page titles and the views' labels by key (`resources.<name>.fields.<field>.label`, ...), and the server refuses to start on a missing key, value or tag. `Text` takes `as="strong"` and `as="em"`. See [Your own texts](https://docs.protobase.net/reference/languages/#your-own-texts).
* **layout:** react-admin's field components `TextField`, `NumberField`, `DateField` (with `format="relative"`), `BooleanField`, `UrlField` and `ChipField` show a record's values inline in a `Text`, a `Link` or a `Summary`, and `Details` with `Summary` draw a line that opens to show more, as HTML's `<details>`, with no script; the build checks each `source` against the records around it, and the text form reads each as its formatted value. See [Field values](https://docs.protobase.net/reference/layouts/#field-values).
* **server:** mail carries attachments (`attachments` on a message, and a template's `send(to, data, mailer, { attachments })`), and people link their own Gmail on the account page (`auth.personalMail: ['gmail']`), so a function sends mail from the caller's mailbox with `context.personalMail`; a missing or expired link rejects with `PersonalMailError` (`not_linked`, `link_expired`), a 409 problem. A test's fake `FunctionContext` needs `personalMail`. See [From someone's own mailbox](https://docs.protobase.net/reference/email/#from-someones-own-mailbox).
* **server:** `auth.personalMail` needs `encryptOAuthTokens: true`, and startup stops without it, naming the setting; Better Auth's `/api/auth/get-access-token` and `/api/auth/refresh-token` are off, so a sign-in provider's tokens never reach the browser. See [auth.personalMail](https://docs.protobase.net/reference/config/sign-in/#authpersonalmail).
* **server:** the token signing keys rotate: a key signs for 30 days and verifies for 7 more, then is deleted (`signingKeyDays`, `signingKeyGraceDays`), and a key made before this version expires 30 days after it was made. `previousSecrets`, or `PROTOBASE_PREVIOUS_SECRETS`, lists the app's old secrets, so the keys keep signing after `secret` changes. New keys and other encrypted values carry their secret's version; an instance of an earlier version cannot read them, so update every instance together. See [Signing keys](https://docs.protobase.net/reference/auth/#signing-keys).
* **server:** one batch write (`POST /api/v1:batchWrite`, and the assistant's and MCP's `batch_write`) takes up to `maxBatchOperations` operations, set in `protobase.config.ts`, 1000 by default instead of the fixed 500; a larger batch is still a `400` and writes nothing. See [`maxBatchOperations`](https://docs.protobase.net/reference/config/api/#maxbatchoperations).
* **ui:** deleting a record that other records point at through a foreign key that refuses the delete opens a dialog listing those records, and the records pointing at them, each a link to its page with a checkbox; once every box is checked, **Delete** removes them, the deepest first, and the record in one batch, all or nothing. `protobase dev` and `serve` read those foreign keys once as they start; an app that calls `createAdmin` itself passes them as `foreignKeys: await blockingForeignKeys(db)`. See [Delete](https://docs.protobase.net/reference/ui-config/).

### Bug Fixes

* **cli:** verify module configuration edits while holding the migration lock, report every module a proposed removal would disable, and remove unused constructor imports.

* **layout:** a `Timeline` draws every record its `filter` matches, read page after page up to its `limit`, now from 1 to 100,000 and 20,000 by default, instead of the earliest 500, which left out the newest work of a long window. A limit that cuts the records keeps the latest by `start` and says how many it shows, and the text form's table holds the latest 500, the earliest first. See [Timeline](https://docs.protobase.net/reference/blocks/#timeline).

* **ui:** a `{{path}}` in a text child, such as a typed layout's `<Text>{run.outcome}</Text>`, is filled from the records around it in the admin app and the text form, as a prop's is, instead of showing as written. See [Data](https://docs.protobase.net/reference/layouts/#data).

## [0.14.2](https://github.com/PrototeamHQ/protobase/compare/v0.14.1...v0.14.2) (2026-10-13)

### Features

* **client:** facets take label and return each value's name ([f511a8b](https://github.com/PrototeamHQ/protobase/commit/f511a8bb9e51bce0cbcd6e41d7260653ff463f9c))
* **client:** list, search, seek and map ask for photos and link their files on the API's origin ([dd7426e](https://github.com/PrototeamHQ/protobase/commit/dd7426e3f763d122d16406151d57555f4e1b8278))
* **client:** list, search, seek and map take labels and return the related names ([5e0bf79](https://github.com/PrototeamHQ/protobase/commit/5e0bf79944125b1aaade5c2c5289b3837a2b5f64))
* **examples:** the portal saves listings with a heart, and visitors keep Favorites in the bar ([36b3c1b](https://github.com/PrototeamHQ/protobase/commit/36b3c1bf7e37dc6708c7103a5719dcef59985f0f))
* **query:** relatedRows reads the first rows of many records in one lateral query ([4e4108e](https://github.com/PrototeamHQ/protobase/commit/4e4108e67089ec0157b3e50eb30242710248fad9))
* **schema:** cards save their record with a favorite button; views take listOf and sign-in prompts ([7b57f2e](https://github.com/PrototeamHQ/protobase/commit/7b57f2e56be66bf1baca7d40e2713e60aabc0525))
* **server:** a list's labels option names the records its relations point at, under their access ([f896ec6](https://github.com/PrototeamHQ/protobase/commit/f896ec6ce084bb590ad7f8dd184ee2f15606554e))
* **server:** a list's photos bring each record's first photos in one query, under their own access ([437a052](https://github.com/PrototeamHQ/protobase/commit/437a052785c946363195f7b8545cb5dd8d120ae9))
* **server:** facets take label, naming a relation's values by the records they point at ([172ec3d](https://github.com/PrototeamHQ/protobase/commit/172ec3db642c7db708a455f6d6c19a1e17e2354b))
* **ui:** a heart on cards, saved records listed by listOf, and sign-in prompts for visitors ([2b0effd](https://github.com/PrototeamHQ/protobase/commit/2b0effd9647f31954e3bc6d4f466f7da5e198abb))
* **ui:** card photos swipe on touch, arrows on picture hover, dots always, no swipe in rows ([7424cea](https://github.com/PrototeamHQ/protobase/commit/7424cea61f6adc1f28317c7b5e702f46eba07737))
* **ui:** cards read their photos from the list's answer, without a request per card ([9340aa5](https://github.com/PrototeamHQ/protobase/commit/9340aa52bdf3df42ef61958e0902ca3b87fd0d0d))
* **ui:** list pages name relations from the list call instead of a lookup per relation ([58a3ff2](https://github.com/PrototeamHQ/protobase/commit/58a3ff2b7266dd9c197ef62fe1ddb80b7e28c391))
* **ui:** the filter panel names relation facets from the facets call ([afa639e](https://github.com/PrototeamHQ/protobase/commit/afa639eb61c094d40739933441ab6c1af375c053))

### Bug Fixes

* **ui:** card photos load with the card, so the dots show before the picture is touched ([1286ffb](https://github.com/PrototeamHQ/protobase/commit/1286ffb28dc4fa6d9704bd1f34ce099773f5f630))
* **ui:** the list page's map fills the screen edge to edge on phones, without the in-view count ([e2f9289](https://github.com/PrototeamHQ/protobase/commit/e2f928981a49949fafab59425d369a6df1ad9191))

## [0.14.1](https://github.com/PrototeamHQ/protobase/compare/v0.14.0...v0.14.1) (2026-10-13)

### Bug Fixes

* **ui:** list pages scroll natively with the page, drawing only the rows in view, without a counter ([3ea076a](https://github.com/PrototeamHQ/protobase/commit/3ea076a95713770cf442f6bf85537b767f981b42))

## [0.14.0](https://github.com/PrototeamHQ/protobase/compare/v0.13.4...v0.14.0) (2026-10-13)

### ⚠ BREAKING CHANGES

* **schema:** helpers only the protobase packages use move to @protobase/schema/internal

* **schema:** helpers only the protobase packages use move to @protobase/schema/internal ([fe137ad](https://github.com/PrototeamHQ/protobase/commit/fe137adbdedc2898d6f3b575a91c9c17b118b157))

### Features

* **presets:** pin the [@protobase](https://github.com/protobase) packages to the release's major range, locked at the release ([e95c51a](https://github.com/PrototeamHQ/protobase/commit/e95c51aba1d7c07250db02fdf6887c52f14f67fc))
* **schema:** a doc comment on every public item, and the types its builders hand out exported ([8ed0633](https://github.com/PrototeamHQ/protobase/commit/8ed063387c9624e50fbb36826e000e63d54cb98d))

## [0.13.4](https://github.com/PrototeamHQ/protobase/compare/v0.13.3...v0.13.4) (2026-10-13)

### Features

* **server:** storeFile writes a file into the app's provider outside a request, folder or bucket ([a9bd5eb](https://github.com/PrototeamHQ/protobase/commit/a9bd5ebe7df9c8a7ba81267783265f62d030bcec))

### Bug Fixes

* **examples:** the portal seed stores its photos with storeFile, so they reach the app's bucket ([47458a3](https://github.com/PrototeamHQ/protobase/commit/47458a3522a8e3b5a331366b65d56d1798bd9908))

## [0.13.3](https://github.com/PrototeamHQ/protobase/compare/v0.13.2...v0.13.3) (2026-10-13)

### Bug Fixes

* **release:** pack the packages one at a time, so no pack reads another's package.json half-written ([4abb750](https://github.com/PrototeamHQ/protobase/commit/4abb75089b307ccd8c0107b49dda2d502b8442a0))

## [0.13.2](https://github.com/PrototeamHQ/protobase/compare/v0.13.1...v0.13.2) (2026-10-13)

### Features

* **client:** file values carry image variants and a placeholder; fileUrl links a variant ([13f7b6f](https://github.com/PrototeamHQ/protobase/commit/13f7b6ffc1f353605ab88184c5788362a0784bbb))
* **examples:** the property portal's photos get card and thumbnail variants and placeholders ([0540c21](https://github.com/PrototeamHQ/protobase/commit/0540c210dc501317e888c9987180c2fefb02269d))
* **schema:** file fields name a placeholder column and declare image variants ([5b7366f](https://github.com/PrototeamHQ/protobase/commit/5b7366f383a7c19bb41a90992a0c0f0fa33ee93c))
* **server:** image fields store resized variants and a ThumbHash placeholder with sharp ([bf7df20](https://github.com/PrototeamHQ/protobase/commit/bf7df204b83c8c7ea12344727089e1eae4135813))
* **ui:** images show their ThumbHash while loading; thumbnails and cards use the smallest variant ([117257e](https://github.com/PrototeamHQ/protobase/commit/117257ef860a613e6824f8eca7ebbcb31912223c))

## [0.13.1](https://github.com/PrototeamHQ/protobase/compare/v0.13.0...v0.13.1) (2026-10-13)

### Features

* **client:** map() asks for the records in a map's view, or buckets of them ([4945fb1](https://github.com/PrototeamHQ/protobase/commit/4945fb1c2e4a0000491813944e0499b87e5c925c))
* **query:** mapBuckets counts matching records per map grid cell sized for the zoom ([eb877c9](https://github.com/PrototeamHQ/protobase/commit/eb877c9c6212325aaf373d5f3b97f98cba37adef))
* **schema:** a list address keeps where its map looks ([3396cbc](https://github.com/PrototeamHQ/protobase/commit/3396cbc820769b9628d81882c50c3cb048bc9c26))
* **server:** a :map action answers the records in a bounding box, or buckets of them by zoom ([6d4f91f](https://github.com/PrototeamHQ/protobase/commit/6d4f91fd4bd1c2483bfe19fa8a1e552b68400cf2))
* **ui:** the map asks for the records in its view as it moves, bucketed by zoom, without Show more ([495f823](https://github.com/PrototeamHQ/protobase/commit/495f8233ac6cfaa0dbc0c7b3d236829704f7d076))

## [0.13.0](https://github.com/PrototeamHQ/protobase/compare/v0.12.22...v0.13.0) (2026-10-13)

### ⚠ BREAKING CHANGES

* **ui:** page tables and related lists show the list's displays, capped with a link to the list

### Features

* **ui:** cards scroll like the table, loading only the cards in view, and Back returns to them ([911a365](https://github.com/PrototeamHQ/protobase/commit/911a3656b8849b8ccb5b1d45e2cdac30223e333a))
* **ui:** page tables and related lists show the list's displays, capped with a link to the list ([ab36ab0](https://github.com/PrototeamHQ/protobase/commit/ab36ab07255de854c7115dbf608bdcaac495867d))
* **ui:** the data grid can size itself to show a few rows whole, without scrolling or footer ([6bcc5da](https://github.com/PrototeamHQ/protobase/commit/6bcc5da964dcd5622039eedeab0f7a8a10fad118))

### Bug Fixes

* **query:** a page token only continues the filter it was issued for ([6f0378c](https://github.com/PrototeamHQ/protobase/commit/6f0378c1e65d575f60cb0ff6e4fab9fc249c17a6))
* **ui:** a list keeps paging by cursor after a sort round trip or going back to it ([b14c473](https://github.com/PrototeamHQ/protobase/commit/b14c473df6c567515952406a666a1fa67d747d9f))
* **ui:** the pages of one scrollbar jump read on from a single seek, so they never overlap ([366d631](https://github.com/PrototeamHQ/protobase/commit/366d63174127e786a47841b8b5fc048e83f7d282))

## [0.12.22](https://github.com/PrototeamHQ/protobase/compare/v0.12.21...v0.12.22) (2026-10-13)

### Features

* **ui:** cards show a bold amount and a footer line; the portal's listing cards use them ([7ec1e29](https://github.com/PrototeamHQ/protobase/commit/7ec1e297ab88d41ccc5d8874fe13a7fa0ed0e320))
* **ui:** d.map shows a list's records on a map with their card; the portal's listings use it ([9431cfb](https://github.com/PrototeamHQ/protobase/commit/9431cfbf5a9301cf3b2723ce854c32ea25c89ac4))

## [0.12.21](https://github.com/PrototeamHQ/protobase/compare/v0.12.20...v0.12.21) (2026-10-13)

### Features

* **ui:** the mobile top bar has a back button to the previous breadcrumb ([c7ff702](https://github.com/PrototeamHQ/protobase/commit/c7ff702b417fabf793e8f48ae97a29a9c6be2091))

## [0.12.20](https://github.com/PrototeamHQ/protobase/compare/v0.12.19...v0.12.20) (2026-10-13)

### Bug Fixes

* **cli:** serve keeps the native Response, so s3Files uploads stop storing [object Response] ([3e72699](https://github.com/PrototeamHQ/protobase/commit/3e7269965201df55364447c3c854b6d81fdfafce))

## [0.12.19](https://github.com/PrototeamHQ/protobase/compare/v0.12.18...v0.12.19) (2026-10-13)

### Features

* a record layout shows the record's position on a map with l.map, from PROTOBASE_MAP_STYLE_URL ([aa7f7b7](https://github.com/PrototeamHQ/protobase/commit/aa7f7b7169d3960b0cf9e2956456a5af7e6b3e50))
* the property portal shows a listing on a map, with development tiles from bun run map:tiles ([00c962c](https://github.com/PrototeamHQ/protobase/commit/00c962c053b7f8be6ff5c34dbcfa34464f432867))

## [0.12.18](https://github.com/PrototeamHQ/protobase/compare/v0.12.17...v0.12.18) (2026-10-13)

### Features

* **server:** s3-compatible file providers, and byte and file limits per provider ([b8b7242](https://github.com/PrototeamHQ/protobase/commit/b8b72428cb86a33cbd81c09cb3be19ece2d48fbf))

## [0.12.17](https://github.com/PrototeamHQ/protobase/compare/v0.12.16...v0.12.17) (2026-10-12)

### Bug Fixes

* **release:** wait for npm to serve every [@protobase](https://github.com/protobase) package as bun install asks for it ([2e6b995](https://github.com/PrototeamHQ/protobase/commit/2e6b99521344d7981759c8bd75c77bebbb4ae49a))

## [0.12.16](https://github.com/PrototeamHQ/protobase/compare/v0.12.15...v0.12.16) (2026-10-12)

### Features

* **property-portal:** a mobile bottom bar for members and admins, and one for visitors ([9db8220](https://github.com/PrototeamHQ/protobase/commit/9db8220f2c8e10f334e987f18a596bb5106b8807))

## [0.12.15](https://github.com/PrototeamHQ/protobase/compare/v0.12.14...v0.12.15) (2026-10-12)

### Features

* **ui:** a cards display steps through a record's photos with arrows, loaded on the first press ([9a7be30](https://github.com/PrototeamHQ/protobase/commit/9a7be300d712a218cd7a9120822fa33e966f245b))

## [0.12.14](https://github.com/PrototeamHQ/protobase/compare/v0.12.13...v0.12.14) (2026-10-12)

### Features

* a flags filter shows the records where any chosen boolean field is true ([312acf1](https://github.com/PrototeamHQ/protobase/commit/312acf1cbcf12f163c558cd174b88b9ac5cbd4bb))
* **property-portal:** a listing has a purchase price, a rent or both, and shows under each offer ([a59474d](https://github.com/PrototeamHQ/protobase/commit/a59474dc1349b0f1ac57cb13a5d1f477cab79ee7))
* **ui:** a card leaves out the meta fields that have no value ([a7014b5](https://github.com/PrototeamHQ/protobase/commit/a7014b57495cd7e5a6ac47aff65966d9197aabe0))

### Bug Fixes

* **ui:** a money column shows the view's decimals and has room for its suffix ([3bda15a](https://github.com/PrototeamHQ/protobase/commit/3bda15a5d6df09e4dbfca206bdbfa8a80325f5f9))

## [0.12.13](https://github.com/PrototeamHQ/protobase/compare/v0.12.12...v0.12.13) (2026-10-12)

### Features

* **ui:** on a phone the display switch is a menu beside the title, the sort is in the filters sheet ([62a8038](https://github.com/PrototeamHQ/protobase/commit/62a803840f669f472176c986aa2fefd65ac7513c))

## [0.12.12](https://github.com/PrototeamHQ/protobase/compare/v0.12.11...v0.12.12) (2026-10-12)

### Features

* **ui:** number filters are sliders and reference filters a searchable multi-select ([f0af344](https://github.com/PrototeamHQ/protobase/commit/f0af344382e87afc872932138cbea709f0c6707c))

## [0.12.11](https://github.com/PrototeamHQ/protobase/compare/v0.12.10...v0.12.11) (2026-10-12)

### Features

* property portal cards show the living area in m² with a ruler, EU energy labels and features ([38fb48a](https://github.com/PrototeamHQ/protobase/commit/38fb48a52418aad76e9191c3726a71aaef2212bf))
* **ui:** field suffixes and card icons, coloured arrow badges per value, card flags for booleans ([7747e69](https://github.com/PrototeamHQ/protobase/commit/7747e69c0b4642c45a5d4f27b1db1a92deb46839))

## [0.12.10](https://github.com/PrototeamHQ/protobase/compare/v0.12.9...v0.12.10) (2026-10-12)

### Features

* a property portal example with public listings, search alerts, favorites and private notes ([228a228](https://github.com/PrototeamHQ/protobase/commit/228a228fab60b6f1bb3e14ae61f556a0ea630252))
* **server:** jobs send mail through the app's SMTP server with context.mail ([4d20b08](https://github.com/PrototeamHQ/protobase/commit/4d20b0811d5b32318d768690cb965492d34ad0b4))
* **ui:** a cards display shows a file field as each card's image ([f49fee8](https://github.com/PrototeamHQ/protobase/commit/f49fee8c69b95a9ceade35e94a6f7b704f5ab3ba))
* **ui:** a create address fills in fields of the new record, from a link on a record too ([52049cd](https://github.com/PrototeamHQ/protobase/commit/52049cdd62833c1347c18c9332b71ae89bcc7744))
* **ui:** visitors browse what the anonymous role reads without signing in ([bf51f75](https://github.com/PrototeamHQ/protobase/commit/bf51f7550b3cefeb24f58db5378905ff8237adab))

## [0.12.9](https://github.com/PrototeamHQ/protobase/compare/v0.12.8...v0.12.9) (2026-10-12)

### Features

* **ui:** a frameless ActionCard keeps its content, buttons and confirm dialog without the card ([5df8803](https://github.com/PrototeamHQ/protobase/commit/5df8803ac26f9856ee0e2fec46ab910857e88090))

## [0.12.8](https://github.com/PrototeamHQ/protobase/compare/v0.12.7...v0.12.8) (2026-10-12)

### Features

* **schema:** a capability lists the fields and rows a role gets, and the anonymous role only reads ([d3acfda](https://github.com/PrototeamHQ/protobase/commit/d3acfda735c214778ce745d196d6093477e716fd))
* **server:** requests without a token act as the anonymous role on the resources API ([07ac3bd](https://github.com/PrototeamHQ/protobase/commit/07ac3bd85830a70ed684277cd1e75b569808a899))
* **server:** startup refuses role limits on fields, filters or resources that do not exist ([f41d636](https://github.com/PrototeamHQ/protobase/commit/f41d63645b040e3abec46b318c5ea73f12d6e224))

### Bug Fixes

* **ui:** the list's sort, filters and search share one row, and the view switch matches the buttons ([4b4f524](https://github.com/PrototeamHQ/protobase/commit/4b4f524a56134522a4f69334c5aa0217052c5550))

## [0.12.7](https://github.com/PrototeamHQ/protobase/compare/v0.12.6...v0.12.7) (2026-10-12)

### Bug Fixes

* **ui:** the record's breadcrumb shows a skeleton while the record loads, not its raw key ([ae561e0](https://github.com/PrototeamHQ/protobase/commit/ae561e0c853aebb85952851a88a8256c4a747163))

## [0.12.6](https://github.com/PrototeamHQ/protobase/compare/v0.12.5...v0.12.6) (2026-10-12)

### Bug Fixes

* **cli:** a plugin's plain utilities sit under the app's, so they never undo its responsive layout ([4f017f5](https://github.com/PrototeamHQ/protobase/commit/4f017f5aa621671ce80bdcb4cb48e5829cddc628))

## [0.12.5](https://github.com/PrototeamHQ/protobase/compare/v0.12.4...v0.12.5) (2026-10-12)

### Features

* send the app's errors to a Sentry-compatible tracker set by a DSN ([0509e0f](https://github.com/PrototeamHQ/protobase/commit/0509e0f0cc5b8387e31505b480d23be5d035008f))

## [0.12.4](https://github.com/PrototeamHQ/protobase/compare/v0.12.3...v0.12.4) (2026-10-12)

### Bug Fixes

* **ui:** a record page's phone save controls sit above the bottom bar, never over it ([a9c16d3](https://github.com/PrototeamHQ/protobase/commit/a9c16d3a30f650203010798fca61ea224d72c9a9))

## [0.12.3](https://github.com/PrototeamHQ/protobase/compare/v0.12.2...v0.12.3) (2026-10-12)

### Features

* **client:** a client with an absolute base URL answers each file's URL on that API's origin ([3d2a137](https://github.com/PrototeamHQ/protobase/commit/3d2a137416f14e422d5315076217bbc00026605d))
* **client:** meta takes a signal that gives up waiting ([a8faa32](https://github.com/PrototeamHQ/protobase/commit/a8faa320859c0b90839bfc7352e13b40ac40072a))
* **client:** sourceMeta scopes a source's /meta to an app's resources, routedClient routes calls ([65af56b](https://github.com/PrototeamHQ/protobase/commit/65af56b8ea8a9ce764af6642cf6f635a87576f5d))
* **server:** /meta names the sources of options.sources and PROTOBASE_SOURCES to their roles ([21e98d3](https://github.com/PrototeamHQ/protobase/commit/21e98d380c79d8d0e478954a171c7b413598024f))
* **server:** betterAuthAuthenticator admits the users of trusted apps with the roles it gives them ([24056f8](https://github.com/PrototeamHQ/protobase/commit/24056f8cd88fa66bdc34f778f94807992fcc05e9))
* **ui:** the app draws the resources of its sources as its own, at their own addresses ([1716a03](https://github.com/PrototeamHQ/protobase/commit/1716a0324ff96a7b447f2f38d278dc570714babc))

### Bug Fixes

* **server:** a source's url names its resources API's path, so its /meta is found beside it ([24019ad](https://github.com/PrototeamHQ/protobase/commit/24019ad835b96b73e30cc51e54ad0078d09dcfec))
* **server:** a trusted app's roles map by their own names only, never by an object's built-in keys ([5102e67](https://github.com/PrototeamHQ/protobase/commit/5102e67d7b8d56e5cc359f4380e27d726b7909b5))
* **server:** a trusted app's tokens are admitted when its base URL ends in a slash ([aa83f70](https://github.com/PrototeamHQ/protobase/commit/aa83f70efb2221d6175f69dd927896676203bb35))
* **server:** a trusted app's users get roles here from its global roles only, not an organization's ([45ad79c](https://github.com/PrototeamHQ/protobase/commit/45ad79cbfff7cf19d7c68eef17a5d516fe4d2721))
* **ui:** /meta that gains or loses sources keeps the app drawn, with the sources' layer always there ([eb8a79f](https://github.com/PrototeamHQ/protobase/commit/eb8a79f2c776d575e4cae88f0d4c292a5c89d47f))
* **ui:** useMeta below the app's MetaGate holds the resources of its sources, as the pages do ([bfe9cd0](https://github.com/PrototeamHQ/protobase/commit/bfe9cd05bae0d47e9e06a8b9f618758204ecf838))

## [0.12.2](https://github.com/PrototeamHQ/protobase/compare/v0.12.1...v0.12.2) (2026-10-12)

### Features

* **ui:** a list with a cards display opens in it below the sm breakpoint ([6d70b08](https://github.com/PrototeamHQ/protobase/commit/6d70b088cc2beaa46c5c8e74674e29651e962e5e))

## [0.12.1](https://github.com/PrototeamHQ/protobase/compare/v0.12.0...v0.12.1) (2026-10-12)

### Bug Fixes

* **cli:** a plugin's field types resolve React with Node's resolution, so installed projects build ([dc1225d](https://github.com/PrototeamHQ/protobase/commit/dc1225d00989cc2762a3d115467cde0d90ff397d))

## [0.12.0](https://github.com/PrototeamHQ/protobase/compare/v0.11.1...v0.12.0) (2026-10-12)

### ⚠ BREAKING CHANGES

* **cli:** protobase build copies the prebuilt shell and builds the project's UI as plugins

### Features

* **cli:** protobase build copies the prebuilt shell and builds the project's UI as plugins ([873faa7](https://github.com/PrototeamHQ/protobase/commit/873faa75f4ab40d6fc1cac52063796208c28dda3))
* d.cards takes a card component of the project or a plugin to draw each record ([492340b](https://github.com/PrototeamHQ/protobase/commit/492340b00ea8e9df0fff3573744914c00c14e486))
* plugins register field types that a view picks with .widget(), checked at startup ([209ae1a](https://github.com/PrototeamHQ/protobase/commit/209ae1afada8034625ec515644814ce1f1bca4aa))
* protobase.theme.css themes the app through its tokens, with radius and font as tokens ([47cc534](https://github.com/PrototeamHQ/protobase/commit/47cc5342e7335ddd7337bb6ca65dc31268a772bd))

## [0.11.1](https://github.com/PrototeamHQ/protobase/compare/v0.11.0...v0.11.1) (2026-10-12)

### Features

* **cli:** protobase build-plugin writes a plugin's module, its stylesheet and plugin.json ([3563307](https://github.com/PrototeamHQ/protobase/commit/356330724a4ec543ab183065c8803fdecba277c9))
* **cli:** the admin app shares React and @protobase/ui with plugins through an import map ([ef36c0a](https://github.com/PrototeamHQ/protobase/commit/ef36c0af5be41037c80b8d7dfc650e5d1a2d6543))
* **layout:** component(name, { plugin }) declares a plugin's component, which the build skips ([d1c14ed](https://github.com/PrototeamHQ/protobase/commit/d1c14ed361db8d3293dd1e66254c568e3614bdef))
* **server:** /meta names the plugins of options.plugins and PROTOBASE_PLUGINS to their roles ([f23e8d7](https://github.com/PrototeamHQ/protobase/commit/f23e8d7cfa68cb2c367a34bc21fe8f7c40c95d24))
* **ui:** the app loads the plugins /meta names, with definePlugin, usePlugin and a plugin API ([a25bc9f](https://github.com/PrototeamHQ/protobase/commit/a25bc9f15b037d9f2390c7b79212c61ef577fed4))

## [0.11.0](https://github.com/PrototeamHQ/protobase/compare/v0.10.0...v0.11.0) (2026-10-12)

### ⚠ BREAKING CHANGES

* a link in the app goes to an address in to, and an href in the app is refused at startup

### Features

* a link in the app goes to an address in to, and an href in the app is refused at startup ([a86e641](https://github.com/PrototeamHQ/protobase/commit/a86e641fdb6ee317f0ee8ac7fb6137bd3d486e3e))
* **cli:** the build fails on a declared component that protobase.ui.tsx does not export ([e577867](https://github.com/PrototeamHQ/protobase/commit/e5778677ec46d5d5dc9b9c5446d5f84c8c95a088))
* **schema:** a record layout holds custom components with l.custom ([abeb78f](https://github.com/PrototeamHQ/protobase/commit/abeb78f43fa196d7ef706a8a8d055f3cdff84425))
* **schema:** a view's list has card and custom component displays besides its table ([ae7f394](https://github.com/PrototeamHQ/protobase/commit/ae7f394134d73c21ae71e6b3b5a8d2db249d6cdd))
* **ui:** protobase.ui.tsx exports each custom component by name, from a file of its own ([62bba4e](https://github.com/PrototeamHQ/protobase/commit/62bba4e634f47119d77ddcd81bf639b9eeec72e3))
* **ui:** the list page switches between its table, cards and custom displays in the address ([bfb3c88](https://github.com/PrototeamHQ/protobase/commit/bfb3c8888542e9b55dd2fd1a9ed24ca71290a11c))
* **ui:** the record page draws a layout's custom components with the record around them ([35bd300](https://github.com/PrototeamHQ/protobase/commit/35bd30059543545909c2fa21d4929f428be35125))

### Bug Fixes

* one walker over typed field references keeps hidden fields out of views and custom props ([0cf8540](https://github.com/PrototeamHQ/protobase/commit/0cf8540e9086ec7454ac3c0d29ebf8a3a66d805e))
* **ui:** the list and create pages open a record whose key holds a slash ([ac21047](https://github.com/PrototeamHQ/protobase/commit/ac21047abf5a636f070f86d66ab9f9f599c2ff39))

## [0.10.0](https://github.com/PrototeamHQ/protobase/compare/v0.9.0...v0.10.0) (2026-10-11)

### ⚠ BREAKING CHANGES

* **server:** a passkey domain for new passkeys, each passkey keeping its RP ID for sign-in
* **server:** a session acts with one active role, its token's only one; write an auth migration
* snake_case resource and field names in the examples, docs, starters and built-in resources

### Features

* **client,ui:** sign in with a passkey of each domain people's passkeys were made for ([ba71e38](https://github.com/PrototeamHQ/protobase/commit/ba71e38415b08aaa4d7e745f963338a68a2948f8))
* **client:** session.roles reads the active role and switches it ([3caed04](https://github.com/PrototeamHQ/protobase/commit/3caed042950fdca3a1561fe5825257be417ca964))
* **erp:** a bottom bar for the warehouse role ([5d2fde0](https://github.com/PrototeamHQ/protobase/commit/5d2fde06b12ca0417aa9aee56cf53552a2f914b4))
* **schema:** bottomBar(), tabs on phones for some roles, with pure checks ([353ae42](https://github.com/PrototeamHQ/protobase/commit/353ae4297c160382b0b5a4cfc74020a618e8b0a5))
* **server:** a passkey domain for new passkeys, each passkey keeping its RP ID for sign-in ([a25cb1e](https://github.com/PrototeamHQ/protobase/commit/a25cb1e8861216785d70b457046aa5a8d207fa40))
* **server:** a session acts with one active role, its token's only one; write an auth migration ([1fc2b5f](https://github.com/PrototeamHQ/protobase/commit/1fc2b5f75e839d880b9fafc35358c31d1091d51f))
* **server:** an app on several origins with createAuth({ origins }) and PROTOBASE_ORIGINS ([d27adb2](https://github.com/PrototeamHQ/protobase/commit/d27adb244b96580ab3b184d69eb4dd066558a328))
* **server:** bottom bars in /meta, the one naming the active role, checked at startup ([6a6a86e](https://github.com/PrototeamHQ/protobase/commit/6a6a86ee6e863991254382446a0de4227076bc5c))
* **server:** cross-origin calls to the API from the app's origins and PROTOBASE_CORS_ORIGINS ([0746882](https://github.com/PrototeamHQ/protobase/commit/0746882012ad8279c0b3c45d5692272dc32d6c60))
* **server:** relative OpenAPI servers and Scalar document url, right on any host and prefix ([e2b789a](https://github.com/PrototeamHQ/protobase/commit/e2b789ab6b8163a404ecd09448b46a6794cf6f59))
* snake_case resource and field names in the examples, docs, starters and built-in resources ([2c44acd](https://github.com/PrototeamHQ/protobase/commit/2c44acd00e924f43f3848f6270595ac2ae0190e1))
* **ui:** a role switcher in the profile menu; the shell follows the active role ([1096b4e](https://github.com/PrototeamHQ/protobase/commit/1096b4ef9b29a07ec3a71d6e47766f03d9bfa3f4))
* **ui:** an iOS-style bottom bar on phones, with More opening the navigation drawer ([df647b7](https://github.com/PrototeamHQ/protobase/commit/df647b7db469e41d3c5d168fab6d41432fd96855))

### Bug Fixes

* **ci:** install Playwright Chromium before the checks so the e2e tests can launch it ([347692d](https://github.com/PrototeamHQ/protobase/commit/347692d61c943de5d14a22a9996e7707e885ed0c))
* **erp:** a jobs migration for the ordered enqueue of e389f9c ([f3e1015](https://github.com/PrototeamHQ/protobase/commit/f3e1015bfc42ca87d8a7dd53e985ef9cc75b8408))
* **server:** ordered jobs enqueued in one transaction run in enqueue order ([e389f9c](https://github.com/PrototeamHQ/protobase/commit/e389f9ce6a8669aa6d7861b8866d7b6c774e9208))

## [0.9.0](https://github.com/PrototeamHQ/protobase/compare/v0.8.2...v0.9.0) (2026-10-11)

### ⚠ BREAKING CHANGES

* **server:** deliver resource events to subscriptions, signed, retried and shaped per receiver

### Features

* **cli:** dev, serve and worker deliver events; protobase migration writes jobs for events ([25bb1fc](https://github.com/PrototeamHQ/protobase/commit/25bb1fcb7f1a1483ecdb26986e4d5007f249f30b))
* **cli:** protobase migration writes the webhooks schema; dev and serve check it ([368afea](https://github.com/PrototeamHQ/protobase/commit/368afea4f6485d5fd090635bab0d16c9511607e7))
* **schema:** webhookResources, the pages of webhook subscriptions and their deliveries ([669a655](https://github.com/PrototeamHQ/protobase/commit/669a6551ff309b16ec7d48a7b400478ce07ddaf0))
* **server:** deliver resource events to subscriptions, signed, retried and shaped per receiver ([8ceb61e](https://github.com/PrototeamHQ/protobase/commit/8ceb61e78681776536ac170573ead54f675911f9))
* **server:** wake a job's worker in this process, rather than at its next poll ([ec6a94b](https://github.com/PrototeamHQ/protobase/commit/ec6a94b0637228dc4d0e353cddf6eb44b5d49c8a))
* **server:** webhooks(), subscriptions made in the admin app that deliver as their owner ([bea11f2](https://github.com/PrototeamHQ/protobase/commit/bea11f2e3beff2799e09a6ba9a9ed74c621b41f1))

## [0.8.2](https://github.com/PrototeamHQ/protobase/compare/v0.8.1...v0.8.2) (2026-10-11)

### Features

* **cli:** dev and serve run the app's jobs; PROTOBASE_JOBS=off leaves them to another process ([33de967](https://github.com/PrototeamHQ/protobase/commit/33de96731b5d23b276841f23b2daef9caf19aa6a))
* **cli:** protobase migration writes the jobs schema for a config with jobs ([77d4c37](https://github.com/PrototeamHQ/protobase/commit/77d4c37a0ae7cac59d4177be831b189431ebb693))
* **cli:** protobase worker, and POST /api/jobs/drain in serve with PROTOBASE_JOBS_DRAIN_TOKEN ([eb9ea49](https://github.com/PrototeamHQ/protobase/commit/eb9ea498a8de42d3d259ec4fd64a4d727106e5ab))
* **presets:** the ERP marks a sent invoice overdue with a job the day after it is due ([967eb2d](https://github.com/PrototeamHQ/protobase/commit/967eb2d35a4dea5a76bcd205959c2c27c040d9a7))
* **presets:** the ERP marks every sent invoice past its due date overdue each night ([625dc81](https://github.com/PrototeamHQ/protobase/commit/625dc81e0d2a3780712ad845e3fe18190d80c255))
* **server:** a failed jobs page for admins, with retry and delete ([ee69e18](https://github.com/PrototeamHQ/protobase/commit/ee69e1885325908c16ba26c1b5a1706df7e27010))
* **server:** jobs on pg-boss: defineJob, enqueue in the caller's transaction, workers, schema check ([5f7cfb6](https://github.com/PrototeamHQ/protobase/commit/5f7cfb62b76dddec6f6e252d3fc8da5d7d3f5fc8))
* **server:** recurring jobs, jobs.next_due() and a drain endpoint for hosts that let apps sleep ([372ff4e](https://github.com/PrototeamHQ/protobase/commit/372ff4e2cca20878a39b2f2efe230af31548cc8e))

## [0.8.1](https://github.com/PrototeamHQ/protobase/compare/v0.8.0...v0.8.1) (2026-10-11)

### Features

* **cli:** protobase migration writes what auth and events need; dev and serve check the capture ([43452c5](https://github.com/PrototeamHQ/protobase/commit/43452c596307b49143280ecd54785ec37a41114b))
* **schema:** resource events with .events(), the e helpers and the event catalogue in the model ([d34c8b7](https://github.com/PrototeamHQ/protobase/commit/d34c8b793eb49445653ef8ad960f138dfc65da39))
* **server:** capture changes by trigger into changes.outbox, as a migration checked at startup ([94f2d5a](https://github.com/PrototeamHQ/protobase/commit/94f2d5adac2dfb63d4b7cecf673a7e0417be35f7))
* **server:** coalesce captured changes per record, tell soft deletes apart and match events ([2687ee7](https://github.com/PrototeamHQ/protobase/commit/2687ee7b9a0f4196e0d8e5eedcace07666ef113c))

## [0.8.0](https://github.com/PrototeamHQ/protobase/compare/v0.7.0...v0.8.0) (2026-10-11)

### ⚠ BREAKING CHANGES

* **presets:** the ERP works in organizations; run its base seed before the first user

### Features

* **cli:** doctor takes a text column for a file field ([3362475](https://github.com/PrototeamHQ/protobase/commit/3362475f5f03d62d63dcf51e31572a04849ac6d6))
* **client:** invoke calls an api function with the user's token ([8269c08](https://github.com/PrototeamHQ/protobase/commit/8269c083757db49b822065e274488ec8c71c96fa))
* **client:** organizations in the auth session: switching, members, roles and invitations ([6320977](https://github.com/PrototeamHQ/protobase/commit/63209772bee6c25db72bf39f80a8030ea0fc4356))
* **client:** upload sends a file for a file field, with progress ([e245385](https://github.com/PrototeamHQ/protobase/commit/e245385b03749c284553dc4cef0fe993894769a4))
* **cli:** file cleanup in serve every hour, and protobase files cleanup ([89dfed9](https://github.com/PrototeamHQ/protobase/commit/89dfed9e664af3ce384e2a2d1fd6d50ca00cd914))
* **cli:** protobase organizations commands, and users create into an organization ([7448dd6](https://github.com/PrototeamHQ/protobase/commit/7448dd6dedad71986847fe7591222179264c438e))
* **cli:** serve one api function per file in functions/ in dev, build and serve ([ef7ce97](https://github.com/PrototeamHQ/protobase/commit/ef7ce9718b8b4e0d6e54cd2e6974044544212a84))
* **presets:** the ERP works in organizations; run its base seed before the first user ([1eb9bb0](https://github.com/PrototeamHQ/protobase/commit/1eb9bb0613c2d316b72bd4d193a24758989bd012))
* **schema:** f.file() with allowed types, max size, provider and derived fields ([27a68a8](https://github.com/PrototeamHQ/protobase/commit/27a68a8e870c93526148aa4fa2cb7e16792d8a54))
* **server:** api functions of the app's own at /api/functions/<name> ([384c946](https://github.com/PrototeamHQ/protobase/commit/384c9467d5d5f776efafd502756d1703f56a6cf5))
* **server:** async organization ids, and the first user owns organizations without members ([6d8698a](https://github.com/PrototeamHQ/protobase/commit/6d8698a2c5a80d9adfdf9a72b99dd34676432f4f))
* **server:** derived fields from uploads: imageSize, aspectRatio, fileSize, fileType, processor() ([d6a6947](https://github.com/PrototeamHQ/protobase/commit/d6a69474ae90567be7abbb04d63696b90b4ff1de))
* **server:** file fields on local disk: uploads, tickets, downloads and scheduled deletes ([17fbf2f](https://github.com/PrototeamHQ/protobase/commit/17fbf2f7b211c233e9dc17fffe9ca687a88abd99))
* **server:** helpers for api functions: readJson, signed webhooks, requireEnv, functionApp ([288d5cd](https://github.com/PrototeamHQ/protobase/commit/288d5cd7ef172ab34f8b60ec4c951e781093b28b))
* **server:** organization invitations, app role grants, ownership transfer and switching ([128a2ff](https://github.com/PrototeamHQ/protobase/commit/128a2ff541811e4cebe5b9c570d3e1549fa5633d))
* **server:** organizations in createAuth, with global and membership app roles in the token ([275c4df](https://github.com/PrototeamHQ/protobase/commit/275c4dff7b9e20e15c0aa8099b227a4877e509bd))
* **ui:** organization switcher, members, invitations and invitation link pages ([fa9b0a0](https://github.com/PrototeamHQ/protobase/commit/fa9b0a0f024a74129cbc5614de270ae007719d4f))
* **ui:** upload, replace and remove files in forms, and show them in lists ([7e37ac0](https://github.com/PrototeamHQ/protobase/commit/7e37ac05f3e48584ccabb02fd83e6af6e04329b9))

### Bug Fixes

* **presets:** remove the organization the ERP organizations test creates ([f4751f2](https://github.com/PrototeamHQ/protobase/commit/f4751f274fc31a828abd2e1200c1df1bae6799c7))

## [0.7.0](https://github.com/PrototeamHQ/protobase/compare/v0.6.0...v0.7.0) (2026-10-10)

### ⚠ BREAKING CHANGES

* **server:** snake_case auth tables and columns; protobase auth migration renames those of 0.6

### Features

* **server:** snake_case auth tables and columns; protobase auth migration renames those of 0.6 ([d48575e](https://github.com/PrototeamHQ/protobase/commit/d48575e0d097789e0c0924bbca6c13a100865423))

## [0.6.0](https://github.com/PrototeamHQ/protobase/compare/v0.5.0...v0.6.0) (2026-10-10)

### ⚠ BREAKING CHANGES

* **server:** a platform sign-in provider from PROTOBASE_SIGN_IN_*; run auth:migrate to upgrade
* **cli,server:** auth schema changes as project migrations for db:migrate, checked at startup

Moving an app back to an earlier release is not supported: below 1.0 a minor version may break. An older release refuses the new `signInPolicy.platformSignIn` column (`text not null`, no default) and sign-in answers 500. To move back anyway, first run `alter table "auth"."signInPolicy" drop column "platformSignIn"`. Before upgrading again, add it back with `alter table "auth"."signInPolicy" add column "platformSignIn" text default 'allowed' not null`.

### Features

* **cli,server:** auth schema changes as project migrations for db:migrate, checked at startup ([5ef236e](https://github.com/PrototeamHQ/protobase/commit/5ef236e1afdd59fbc14024f46b77f77164caf83d))
* **client,ui:** sign in through a ?sign-in=<provider> link, connect providers on the account page ([e6ffccd](https://github.com/PrototeamHQ/protobase/commit/e6ffccd658d89529f3b7e076d2e1a876ed28d5bc))
* **server,cli:** create a user with linked sign-in accounts, and protobase users create --github-id ([5a7933d](https://github.com/PrototeamHQ/protobase/commit/5a7933dbd978acc2a98c6ac122ef9a7f0e062118))
* **server:** a platform sign-in provider from PROTOBASE_SIGN_IN_*; run auth:migrate to upgrade ([f62a86d](https://github.com/PrototeamHQ/protobase/commit/f62a86d74b0313928a72b24c3b91a3bd4ee8f725))

## [0.5.0](https://github.com/PrototeamHQ/protobase/compare/v0.4.1...v0.5.0) (2026-10-10)

### ⚠ BREAKING CHANGES

* **schema,server:** a widget part an app component draws, and the widget() helper

### Features

* **cli:** build and dev with --extend, merging an extension's configs before the project's ([86db663](https://github.com/PrototeamHQ/protobase/commit/86db663b842a7ccb58d52b0fbc665d33e182f4a9))
* **client,ui:** draw widget parts in the dock with the app's components and useBackendData ([ca36f9d](https://github.com/PrototeamHQ/protobase/commit/ca36f9d53c4e6052d1e8d36b93e53a1ed69dfdd1))
* **schema,server:** a widget part an app component draws, and the widget() helper ([d444215](https://github.com/PrototeamHQ/protobase/commit/d444215b1bbf1983694101ec730afc837f053a24))
* **server,ui:** extend a config with others, merging with defineConfig, mergeConfig and mergeUi ([51faaed](https://github.com/PrototeamHQ/protobase/commit/51faaed29d74ff8ec990d5ce9e7c4410cbd79053))
* **server:** app tools in the built-in assistant, with records as the user ([b090ee9](https://github.com/PrototeamHQ/protobase/commit/b090ee94981f2682252143c4f4ff9e15bfbc0c53))

## [0.4.1](https://github.com/PrototeamHQ/protobase/compare/v0.4.0...v0.4.1) (2026-10-10)

### Bug Fixes

* **server:** depend on @simplewebauthn/server so the passkey types in the declarations resolve ([27e238e](https://github.com/PrototeamHQ/protobase/commit/27e238e6befd92497ab62c62d733ad78f4eda1af))

## [0.4.0](https://github.com/PrototeamHQ/protobase/compare/v0.3.5...v0.4.0) (2026-10-10)

### ⚠ BREAKING CHANGES

* **client,ui:** a staff sign-in page, a banner for staff sessions and the log of staff sign-ins
* **server:** emailed codes, passkeys, two-factor and a sign-in policy; run auth:migrate to upgrade
* **client,ui:** emailed codes, passkeys, two-factor steps, account security and a policy page
* **server:** staff sign-in as a person through an operator provider; run auth:migrate to upgrade

### Features

* **client,ui:** a staff sign-in page, a banner for staff sessions and the log of staff sign-ins ([aa2f603](https://github.com/PrototeamHQ/protobase/commit/aa2f603615e6bc43fadd4051e322f773d18e4685))
* **client,ui:** emailed codes, passkeys, two-factor steps, account security and a policy page ([2c1ae90](https://github.com/PrototeamHQ/protobase/commit/2c1ae90264eaf4cba3931b223357bfb17a6251da))
* **server:** emailed codes, passkeys, two-factor and a sign-in policy; run auth:migrate to upgrade ([3e71f4e](https://github.com/PrototeamHQ/protobase/commit/3e71f4e98760dc0f75e7e0d5a3770d370f0da143))
* **server:** staff sign-in as a person through an operator provider; run auth:migrate to upgrade ([fa0313d](https://github.com/PrototeamHQ/protobase/commit/fa0313d57767a2ccb1989bb201e7e348ecd393b1))

## [0.3.5](https://github.com/PrototeamHQ/protobase/compare/v0.3.4...v0.3.5) (2026-10-10)

### Features

* **cli:** build plain ESM bundles for Node and Bun, with Bun's bundler only under --bun ([36e5179](https://github.com/PrototeamHQ/protobase/commit/36e51794c99a3febfc1c6d0767626fdbdfeee04f))
* **client:** a client of the runtime updates endpoint ([a7e68a7](https://github.com/PrototeamHQ/protobase/commit/a7e68a7623b985445ccafcb766b3cbd5ecc0dc3c))
* **cli:** load project files with Vite's module runner so the CLI runs on Node and Bun ([94de5a1](https://github.com/PrototeamHQ/protobase/commit/94de5a1ed2f19dfddc923eb10844647e9e720a03))
* **images:** base protobase-dev on Bun alone, without Node ([eedb7f3](https://github.com/PrototeamHQ/protobase/commit/eedb7f34b1c34fc6429d293b870710f0a2b5289d))
* **server:** name a runtime updates endpoint to admins in /meta ([0d23412](https://github.com/PrototeamHQ/protobase/commit/0d234129c8ce81b135812270587b78d80277d867))
* **ui:** a runtime update button in the top bar ([379ff4f](https://github.com/PrototeamHQ/protobase/commit/379ff4f0437c65493e70b31477bf7e84470e0231))

### Bug Fixes

* **cli:** keep the scratch folder's random name out of bundles that Bun's bundler writes ([4b7faec](https://github.com/PrototeamHQ/protobase/commit/4b7faecd25e28c3dbaa987eb7805138e4957f675))
* **cli:** point to the project's db:up script without assuming pnpm ([9d4352f](https://github.com/PrototeamHQ/protobase/commit/9d4352f294658c2a680147d7e61162c243fbe4ed))
* **ui:** open side panels full screen on phones ([9561119](https://github.com/PrototeamHQ/protobase/commit/95611190be91996304e18e2a0773546df8bc8987))

## [0.3.4](https://github.com/PrototeamHQ/protobase/compare/v0.3.3...v0.3.4) (2026-10-10)

### Bug Fixes

* **ui:** show only the Assistant button's icon on phones ([6a416f7](https://github.com/PrototeamHQ/protobase/commit/6a416f73fedf4e2ec3fb0efe6c8ffd81761c082d))

## [0.3.3](https://github.com/PrototeamHQ/protobase/compare/v0.3.2...v0.3.3) (2026-10-10)

### Bug Fixes

* **server:** greet the SMTP server with the sender's domain instead of [127.0.0.1] ([51e7437](https://github.com/PrototeamHQ/protobase/commit/51e74376b11f0374138fcdadb517f9a2efb504c0))

## [0.3.2](https://github.com/PrototeamHQ/protobase/compare/v0.3.1...v0.3.2) (2026-10-10)

### Bug Fixes

* **cli:** let Bun's bundler write the bundles so Bun reads their non-ASCII text correctly ([38fb2b3](https://github.com/PrototeamHQ/protobase/commit/38fb2b3316d6b7b85bb11a3dee35034cb52a5002))

## [0.3.1](https://github.com/PrototeamHQ/protobase/compare/v0.3.0...v0.3.1) (2026-10-10)

### Bug Fixes

* **ui:** refresh a sidebar group when a record read anew differs from its row ([310cbc9](https://github.com/PrototeamHQ/protobase/commit/310cbc91addbe203a8bca065f05e12d81d09ab62))

## [0.3.0](https://github.com/PrototeamHQ/protobase/compare/v0.2.0...v0.3.0) (2026-10-10)

### ⚠ BREAKING CHANGES

* **server:** keep assistant transcripts in a conversation store and cache their prefix per turn

### Features

* **server:** keep assistant transcripts in a conversation store and cache their prefix per turn ([3882771](https://github.com/PrototeamHQ/protobase/commit/3882771f06cda1f11333021a1fee67c0505d91c9))
* **server:** reasoning effort, cache_control text parts and reasoning details in chat completions ([08e3f67](https://github.com/PrototeamHQ/protobase/commit/08e3f67acab161ce69bb568cee04360926724c88))
* **server:** withCacheBreakpoints marks prompt-cache breakpoints on chat messages ([aeb9661](https://github.com/PrototeamHQ/protobase/commit/aeb9661732c39d3a39bf12b7c03f16c87f87e324))
* **ui:** send the page the user is on with each assistant message ([7b03e48](https://github.com/PrototeamHQ/protobase/commit/7b03e48f755160386bcdc8f985912b350180fb34))

## [0.2.0](https://github.com/PrototeamHQ/protobase/compare/v0.1.6...v0.2.0) (2026-10-10)

### ⚠ BREAKING CHANGES

* **ui:** render assistant backends with generic chat primitives in the shell's dock

### Features

* **client:** a client for assistant backends ([bf5d48c](https://github.com/PrototeamHQ/protobase/commit/bf5d48cf41f8e08c1fcd580595d7233592b1f91c))
* **schema:** the assistant protocol's types, event reducer and event-stream reader ([5da7cd4](https://github.com/PrototeamHQ/protobase/commit/5da7cd4d6d3e5d968e54b2322032d28cddde3f99))
* **server:** name the assistant backend in /api/meta and answer questions with a built-in assistant ([2df1c9a](https://github.com/PrototeamHQ/protobase/commit/2df1c9ae491654cb575f886da71dbaac1de945ca))
* **server:** tool-calling turns, approvals and guarded query tools for the assistant ([aba90a7](https://github.com/PrototeamHQ/protobase/commit/aba90a756ae44c52c9a2e26c552262ad5ae1454c))
* **ui:** render assistant backends with generic chat primitives in the shell's dock ([77b6cac](https://github.com/PrototeamHQ/protobase/commit/77b6cacae2d1a35c339b18af97f83afa274ffe51))

## [0.1.6](https://github.com/PrototeamHQ/protobase/compare/v0.1.5...v0.1.6) (2026-10-09)

### Bug Fixes

* **release:** wait for npm to serve the [@protobase](https://github.com/protobase) packages before writing the image contexts ([e0fa7cc](https://github.com/PrototeamHQ/protobase/commit/e0fa7cc7011a11b67787b8f6db004e352da4f10a))

## [0.1.5](https://github.com/PrototeamHQ/protobase/compare/v0.1.4...v0.1.5) (2026-10-09)

### Features

* **images:** publish ghcr.io/prototeamhq/protobase and protobase-dev at every release ([2d1e1d1](https://github.com/PrototeamHQ/protobase/commit/2d1e1d120cc07062f67a0c288f3885fcf200ef7f))

### Bug Fixes

* **presets:** stop publishing @protobase/presets and write them from a clone with pnpm presets:write ([bbf9b58](https://github.com/PrototeamHQ/protobase/commit/bbf9b58e71d0f9d99cdcebf9b941769c2e1e4d2f))

## [0.1.4](https://github.com/PrototeamHQ/protobase/compare/v0.1.3...v0.1.4) (2026-10-09)

### Features

* **server:** createAuth takes encryptOAuthTokens and an onUserCreated hook ([b84dec5](https://github.com/PrototeamHQ/protobase/commit/b84dec55bc17cef029d90128ca78686720ff020c))

## [0.1.3](https://github.com/PrototeamHQ/protobase/compare/v0.1.2...v0.1.3) (2026-10-09)

### Bug Fixes

* **cli:** doctor checks resources declared on views and materialized views ([6f0df75](https://github.com/PrototeamHQ/protobase/commit/6f0df75aa36692f14b0c94c0bc407efd833cca58))

## [0.1.2](https://github.com/PrototeamHQ/protobase/compare/v0.1.1...v0.1.2) (2026-10-09)

### Features

* **presets:** make the examples standalone presets and publish them as @protobase/presets ([b65e0b6](https://github.com/PrototeamHQ/protobase/commit/b65e0b6d953192ab89c45014bb1177e91e2f608f))

## [0.1.1](https://github.com/PrototeamHQ/protobase/compare/v0.1.0...v0.1.1) (2026-10-09)

### Features

* **server:** social sign-in providers in createAuth, with a Continue with GitHub button ([4bcd207](https://github.com/PrototeamHQ/protobase/commit/4bcd207d329bbf1e971d924c717fa2467ee733b7))
* **ui:** add AssistantDock, and shell actions and rightPanel slots that App passes to AppShell ([67183da](https://github.com/PrototeamHQ/protobase/commit/67183da4a9449eab27bddcbda5bc41bdb18d5ca7))

## 0.1.0 (2026-10-09)

The first public release of the scoped `@protobase/*` packages: `@protobase/cli`, `@protobase/client`, `@protobase/layout`, `@protobase/query`, `@protobase/schema`, `@protobase/server` and `@protobase/ui`.
