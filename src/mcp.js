/**
 * Minimal MCP stdio server (newline-delimited JSON-RPC 2.0).
 * Exposes one tool: `ask` (rendered by hosts as e.g. jev_ask or mcp__jev__ask).
 */
import { createInterface } from 'node:readline'

import { TOOL_DESCRIPTION, runTool } from './tool.js'
import { VERSION } from './version.js'

export const SERVER_NAME = 'jev'
export const SERVER_VERSION = VERSION
export const TOOL_NAME = 'ask'

export const TOOL_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    state: {
      description: 'The text, JSON object or array to judge. Label items (e.g. "### ITEM 3") when asking per-item questions.',
      anyOf: [
        { type: 'string' },
        { type: 'object' },
        { type: 'array' },
      ],
    },
    questions: {
      type: 'object',
      description: 'Questions keyed by the name you want back in answers. Each value is {type:"noul"|"choice"|"score", instructions, criteria?}. choice needs criteria {label: description} (>=2); score needs criteria [low, ..., high] (>=2).',
      additionalProperties: true,
    },
  },
  required: ['state', 'questions'],
  additionalProperties: false,
}

const INSTRUCTIONS = [
  'Jev is a fast System One decision model exposed as one tool: ask.',
  'Use it for batch typed judgements (noul yes/no probability, choice, score) over logs, tool outputs, search results, candidate files or review comments.',
  'Do not use it for writing, exact string/arithmetic work or multi-step reasoning.',
  'It returns judgements with probabilities, not prose.',
].join(' ')

export function handleJsonRpc(message, { runToolImpl = runTool } = {}) {
  if (!message || typeof message !== 'object') return null
  if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    if (message.id !== undefined) {
      return { jsonrpc: '2.0', id: message.id, error: { code: -32600, message: 'Invalid Request' } }
    }
    return null
  }
  const { id, method, params } = message
  const isNotification = id === undefined
  const reply = (result) => (isNotification ? null : { jsonrpc: '2.0', id, result })
  const error = (code, messageText) => (isNotification ? null : { jsonrpc: '2.0', id, error: { code, message: messageText } })

  if (method === 'initialize') {
    const protocolVersion = params?.protocolVersion || '2025-06-18'
    return reply({
      protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      instructions: INSTRUCTIONS,
    })
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return null
  if (method === 'ping') return reply({})
  if (method === 'tools/list') {
    return reply({
      tools: [
        {
          name: TOOL_NAME,
          description: TOOL_DESCRIPTION,
          inputSchema: TOOL_INPUT_SCHEMA,
        },
      ],
    })
  }
  if (method === 'tools/call') {
    const name = params?.name
    if (name !== TOOL_NAME && name !== 'jev_ask' && name !== 'jev') {
      return error(-32602, `Unknown tool: ${String(name)}`)
    }
    return (async () => {
      try {
        const out = await runToolImpl(params?.arguments ?? {})
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: out.text }],
            isError: false,
          },
        }
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: String(err?.message ?? err) }],
            isError: true,
          },
        }
      }
    })()
  }
  if (method === 'resources/list') return reply({ resources: [] })
  if (method === 'prompts/list') return reply({ prompts: [] })
  return error(-32601, `Method not found: ${method}`)
}

export function startMcpServer({ input = process.stdin, output = process.stdout, runToolImpl = runTool, logger = console } = {}) {
  const send = (obj) => {
    if (!obj) return
    output.write(`${JSON.stringify(obj)}\n`)
  }
  return new Promise((resolve) => {
    const rl = createInterface({ input, crlfDelay: Infinity })
    let chain = Promise.resolve()
    rl.on('line', (line) => {
      const trimmed = line.trim()
      if (!trimmed) return
      let parsed
      try {
        parsed = JSON.parse(trimmed)
      } catch {
        send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
        return
      }
      // Process sequentially so responses preserve order and async tool calls do not interleave stdout.
      chain = chain.then(async () => {
        try {
          const response = await handleJsonRpc(parsed, { runToolImpl })
          send(response)
        } catch (err) {
          logger?.error?.(`[jev-mcp] ${String(err?.message ?? err)}`)
          if (parsed && parsed.id !== undefined) {
            send({ jsonrpc: '2.0', id: parsed.id, error: { code: -32603, message: String(err?.message ?? err) } })
          }
        }
      })
    })
    rl.on('close', () => {
      chain.finally(resolve)
    })
  })
}
