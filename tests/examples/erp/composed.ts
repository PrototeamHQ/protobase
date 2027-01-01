import path from 'node:path'
import { loadSourceConfig, projectResources, projectRoles } from '@protobase/cli/internal/project'
import { configExports } from '@protobase/server/config-exports'
import '../../../test-support/load-server'

const config = await loadSourceConfig(path.join(import.meta.dirname, '../../apps/erp'), { command: 'tool', readOnly: true })

/** The ERP as it is served: what its modules bring and what config/ adds to them, in one. */
export const erp = { ...configExports(await projectResources(config)), roles: (await projectRoles(config))! }
