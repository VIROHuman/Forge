import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const serverRoot = path.resolve(here, '../..')

function arg(flag: string) {
  const i = process.argv.indexOf(flag)
  return i === -1 ? undefined : process.argv[i + 1]
}

const brief = arg('--brief')
const docs = arg('--docs')
if (!brief || !docs) {
  console.error('Usage: npm run review -- --brief "..." --docs ./folder')
  process.exit(1)
}

const doctor = spawnSync(process.execPath, ['--import', 'tsx', path.join(serverRoot, 'src/cli/doctor.ts')], {
  cwd: serverRoot,
  stdio: 'inherit',
})
if (doctor.status !== 0) process.exit(doctor.status ?? 1)

const forge = spawnSync(
  process.execPath,
  [
    '--import',
    'tsx',
    path.join(serverRoot, 'src/cli/forge.ts'),
    '--brief',
    brief,
    '--docs',
    docs,
    '--unattended',
    '--profile',
    'review',
  ],
  { cwd: serverRoot, stdio: 'inherit' },
)
process.exit(forge.status ?? 1)
