import test from 'node:test'
import assert from 'node:assert/strict'
import { handleJsonRpc } from '../src/mcp.js'

test('initialize and tools/list', () => {
  const init = handleJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.equal(init.result.serverInfo.name, 'jev')
  const list = handleJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(list.result.tools.length, 1)
  assert.equal(list.result.tools[0].name, 'ask')
  assert.deepEqual(list.result.tools[0].inputSchema.required, ['state', 'questions'])
})

test('notifications get no response', () => {
  assert.equal(handleJsonRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
})

test('tools/call returns text and error flag', async () => {
  const ok = await handleJsonRpc(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ask', arguments: { state: 'x', questions: {} } } },
    { runToolImpl: async () => ({ text: 'q: 0.9 (yes)' }) },
  )
  assert.equal(ok.result.isError, false)
  assert.equal(ok.result.content[0].text, 'q: 0.9 (yes)')

  const bad = await handleJsonRpc(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ask', arguments: {} } },
    { runToolImpl: async () => { throw new Error('nope') } },
  )
  assert.equal(bad.result.isError, true)
  assert.match(bad.result.content[0].text, /nope/)
})

test('unknown tool and unknown method return JSON-RPC errors', () => {
  const e1 = handleJsonRpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'x' } })
  assert.equal(e1.error.code, -32602)
  const e2 = handleJsonRpc({ jsonrpc: '2.0', id: 6, method: 'nope' })
  assert.equal(e2.error.code, -32601)
})
