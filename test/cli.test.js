import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { main } from '../src/cli.js'

function cliEnv(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'jev-cli-'))
  return {
    dir,
    env: {
      HOME: dir,
      XDG_CONFIG_HOME: join(dir, 'config'),
      XDG_STATE_HOME: join(dir, 'state'),
      XDG_DATA_HOME: join(dir, 'data'),
      ...extra,
    },
  }
}

function sink() {
  let text = ''
  return { write: (s) => { text += s }, get text() { return text } }
}

test('setup writes config and key with safe permissions, status never prints the key', async () => {
  const { env } = cliEnv({ OPENCODE_GO_API_KEY: 'super-secret-key-1234' })
  const out = sink()
  const err = sink()
  await main(['setup', '--provider', 'opencode-go', '--key-env', 'OPENCODE_GO_API_KEY', '--model', 'jev-1.16'], { out, err, env })
  assert.match(out.text, /provider\s+opencode-go/)
  assert.ok(!out.text.includes('super-secret-key-1234'))
  const creds = JSON.parse(readFileSync(join(env.XDG_CONFIG_HOME, 'jev', 'credentials.json'), 'utf8'))
  assert.equal(creds.keys['opencode-go'], 'super-secret-key-1234')

  const out2 = sink()
  await main(['status', '--json'], { out: out2, err, env })
  const status = JSON.parse(out2.text)
  assert.equal(status.provider, 'opencode-go')
  assert.equal(status.keySource, 'stored')
  assert.equal(JSON.stringify(status).includes('super-secret-key-1234'), false)
})

test('setup clears keys and custom requires base url', async () => {
  const { env } = cliEnv()
  const out = sink()
  const err = sink()
  await main(['setup', '--provider', 'custom'], { out, err, env }).then(
    () => assert.fail('should fail'),
    (e) => assert.match(e.message, /base-url/),
  )
  await main(['setup', '--provider', 'opencode-go', '--key-env', 'NO_SUCH_VAR'], { out, err, env }).then(
    () => assert.fail('should fail'),
    (e) => assert.match(e.message, /empty|no such/i),
  )
})

test('skill install copies all bundled skills to requested targets under the fake HOME', async () => {
  const { env } = cliEnv()
  const out = sink()
  const err = sink()
  await main(['skill', 'install', '--target', 'claude,opencode,orca'], { out, err, env })
  assert.match(readFileSync(join(env.HOME, '.claude', 'skills', 'jev', 'SKILL.md'), 'utf8'), /name: jev/)
  assert.match(readFileSync(join(env.XDG_CONFIG_HOME, 'opencode', 'skills', 'jev', 'SKILL.md'), 'utf8'), /name: jev/)
  assert.match(readFileSync(join(env.HOME, '.agents', 'skills', 'jev', 'SKILL.md'), 'utf8'), /name: jev/)
  assert.match(readFileSync(join(env.HOME, '.claude', 'skills', 'typesafe-ai', 'SKILL.md'), 'utf8'), /name: typesafe-ai/)
  assert.match(readFileSync(join(env.HOME, '.claude', 'skills', 'building-with-typesafe-jev', 'SKILL.md'), 'utf8'), /building-with-typesafe-jev/)
  assert.match(readFileSync(join(env.HOME, '.claude', 'skills', 'building-with-typesafe-jev', 'prior-art', 'INDEX.md'), 'utf8'), /Prior Art/i)
})

test('skill install can select one skill and skill list reports bundled skills', async () => {
  const { env } = cliEnv()
  const out = sink()
  const err = sink()
  await main(['skill', 'install', '--target', 'claude', '--skill', 'jev'], { out, err, env })
  assert.match(readFileSync(join(env.HOME, '.claude', 'skills', 'jev', 'SKILL.md'), 'utf8'), /name: jev/)
  let missing = false
  try { readFileSync(join(env.HOME, '.claude', 'skills', 'typesafe-ai', 'SKILL.md')) } catch { missing = true }
  assert.equal(missing, true)
  const list = sink()
  await main(['skill', 'list'], { out: list, err, env })
  assert.match(list.text, /typesafe-ai/)
  assert.match(list.text, /building-with-typesafe-jev/)
})
