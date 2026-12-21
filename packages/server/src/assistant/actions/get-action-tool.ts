import { keyParameter, resourceParameter } from '../record-tool-args'
import { defineTool } from '../tools'
import { actionParameter, actionTarget } from './action-target'
import { describeAction } from './describe-action'

/** Describes one action on one record as the caller may run it, with the JSON Schema of its inputs. */
export const getActionTool = () =>
  defineTool({
    name: 'get_action',
    description:
      'Describes one action on one record, as JSON: its name, label, kind, confirm question and whether it is a danger; applies, false with the reason when its condition does not hold for the record; the record\'s etag; and input_schema, the JSON Schema of the inputs run_action takes, with their labels as titles, checks as patterns, choices as enums and defaults. A flow\'s inputs come from its dialogs, filled from the record and from the function reads that need no answer, by dialog name for a flow with several dialogs, and its description is what the dialogs say. An input whose default comes from the record or a read must be answered. A link names where it goes, an update the fields it sets, a create the resource it creates a record of (creates) and the fields it sets, an AI action the field it writes; a browser action runs in the app only. ui: true adds the dialogs as they draw, with the reads\' answers, for a client that draws them itself.',
    parameters: {
      type: 'object',
      properties: {
        resource: resourceParameter,
        key: keyParameter,
        action: actionParameter,
        ui: { type: 'boolean', description: 'Also return the dialogs as they draw (ui), for a client that draws them itself.' },
      },
      required: ['resource', 'key', 'action'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (args, context) => {
      const target = await actionTarget(args, context)
      if (typeof target === 'string') return target
      return JSON.stringify(await describeAction(target, args.ui === true, context.locale ?? 'en'))
    },
  })
