import type { AdminOptions } from '@protobase/server'
import { assistantSettings } from '@protobase/server/internal/project'

/** Whether the built-in assistant serves, with its key set in `env` or the options: its conversations need the assistant schema. */
export const builtInAssistantOn = (assistant: AdminOptions['assistant'], env: Record<string, string | undefined>) => assistantSettings(assistant, env)?.kind === 'built-in'
