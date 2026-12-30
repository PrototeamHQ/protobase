/** JSON on stdin for `protobase-serve call <bundle> users.create`. Omit both password fields for a passwordless account. */
export type UsersCreateInput = {
  email: string
  name?: string
  role?: string
  password?: string
  generatePassword?: boolean
}

/** A failed call exits with a nonzero status and writes its error to the same stream as a successful answer. */
export type OperationError = { error: string; code: 'unknown_operation' | 'invalid_input' | 'operation_failed' }

/** Only a newly generated password is returned. An existing account is left unchanged. */
export type UsersCreateAnswer =
  | { created: true; id: string; role: string; password?: string }
  | { created: false }
  | { error: string; code: 'role_required' | 'unknown_role'; roles: readonly string[] }
  | OperationError
