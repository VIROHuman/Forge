import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
import { AgentDefinitionSchema } from '../types.js'
import { ingestAdhoc } from '../runner/adhoc.js'
import { runAgent } from '../runner/agentRunner.js'
import { config } from '../config.js'
import { id } from '../util/text.js'

function arg(flag: string) {
  const i = process.argv.indexOf(flag)
  return i === -1 ? undefined : process.argv[i + 1]
}

async function main() {
  const agentPath = arg('--agent')
  if (!agentPath) {
    console.error('Usage: npm run chat -- --agent artifacts/<run>/agent.final.json [--docs folder]')
    process.exit(1)
  }
  const agent = AgentDefinitionSchema.parse(JSON.parse(fs.readFileSync(agentPath, 'utf8')))
  const docs = arg('--docs') ?? path.join(path.dirname(agentPath), 'docs')
  const chunks = fs.existsSync(docs) ? await ingestAdhoc(docs) : []
  const sessionId = id('cli')
  const rl = readline.createInterface({ input, output })
  console.log(`Loaded ${agent.name}. Empty line to exit.`)
  for (;;) {
    const message = await rl.question('you> ')
    if (!message.trim()) break
    const out = await runAgent({ agent, message, chunks, docsDir: docs, sessionId })
    console.log(`agent> ${out.refused ? '[refused] ' : ''}${out.answer}`)
    if (out.citations.length) console.log('  cites:', out.citations.map((c) => c.source).join(', '))
  }
  rl.close()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
