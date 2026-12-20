import { sql } from 'kysely'
import type { AuthHooks } from '@protobase/server'
export const generateUserId: AuthHooks['generateUserId'] = async ({ db }) =>
  (await sql<{ id: string }>`select nextval(${`${process.env.TEST_AUTH_SCHEMA}.user_ids`}::regclass)::text as id`.execute(db)).rows[0]!.id
