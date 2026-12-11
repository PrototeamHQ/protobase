# The Supabase Auth recording

`tests/supabase-auth/` checks a project that shares its users with Supabase Auth without running Supabase. It replays
`tests/supabase-auth/recording/`, recorded from Supabase's Postgres image and Supabase Auth, on the tests' Postgres:

- `roles.sql`: Supabase's roles, their attributes, settings and memberships (`pg_dumpall --roles-only`, no passwords).
- `schema.sql`: the `auth` and `public` schemas after Supabase Auth's migrations, owners and grants included.
- `database.json`: the owner and grants of Supabase's `postgres` database.
- `actions.json`: the SQL Supabase Auth ran for each action the test takes (sign-up, password sign-in, a refused
  password, one-time-code sign-in, a user's own metadata update, a ban and its lifting), each done twice on different
  users. A value that differs between the two runs is one the replay makes anew or takes from the test; the rest are
  Supabase Auth's constants.
- `code-sign-in-nulls.json`: the columns of `auth.users` that, left NULL, make Supabase Auth refuse a one-time-code
  sign-in, and its answer.

Nothing records it automatically, in CI or on a schedule: a stale recording is acceptable until it is recorded again.

## Recording it again

Record it after raising the images in `tests/supabase-auth/stack.sh`, or when the test needs an action the recording
lacks. It needs Docker and Bun:

```sh
tests/supabase-auth/record.sh
```

It starts both images with `stack.sh`, has Postgres log every statement with its parameters, takes each action through
Supabase Auth's API, writes the files above and removes the containers. Then run `bun run test:supabase-auth` against
the tests' Postgres (`bun run db:up`) and commit the recording with the change that needed it.

A new action is recorded in `tests/supabase-auth/recorder/actions.ts` and replayed in
`tests/supabase-auth/replica/supabase-auth.ts`. The recorder fails when the two runs of an action ran different SQL.
The replay fails on a value of a run it has no rule for, with one exception: a text value that differs between the runs
and matches none of the run's values is taken for one Supabase Auth generates, such as a token, and replaced by a random
string of the same length and letters. So give the two runs of a new action different values only where the test's
call differs too, record each value it sends in the run's context, and check the new action's replayed statements for
random strings where a value of the test belongs.
