/**
 * Native OpenCode plugin: registers `jev_ask` as an explicit, opt-in tool.
 * No hooks, no guardrails, no automatic calls — the agent calls it only if it
 * decides it needs a typed Jev judgment.
 *
 * It reads the same user-level config/credentials as the CLI (`jev setup`).
 */
import { tool } from '@opencode-ai/plugin'
import { TOOL_DESCRIPTION, runTool } from '../../src/tool.js'

export const JevPlugin = async () => {
  return {
    tool: {
      jev_ask: tool({
        description: TOOL_DESCRIPTION,
        args: {
          state: tool.schema.any().describe(
            'The text, JSON object or array to judge. Label items (e.g. "### ITEM 3") when asking per-item questions.',
          ),
          questions: tool.schema.record(tool.schema.string(), tool.schema.any()).describe(
            'Questions keyed by answer name: {type:"noul"|"choice"|"score", instructions, criteria?}. choice criteria is {label: description}; score criteria is an ordered array of labels.',
          ),
        },
        async execute(args, context) {
          try {
            const result = await runTool(args, { signal: context?.abort })
            return result.text
          } catch (error) {
            return `jev could not run: ${error?.message ?? error}`
          }
        },
      }),
    },
  }
}

export default {
  id: 'jev-agent',
  server: JevPlugin,
}
