#!/usr/bin/env node
import { startMcpServer } from '../src/mcp.js'

startMcpServer().catch((error) => {
  console.error(`[jev-mcp] ${error?.message ?? error}`)
  process.exitCode = 1
})
