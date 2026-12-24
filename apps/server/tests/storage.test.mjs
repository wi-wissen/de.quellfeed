import { afterAll, beforeAll, expect, it } from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { ServerSession } from '@quell-feed/core/server.js'
import { saveToServer, syncWithServer } from '@quell-feed/core/serverSync.js'
import { PASSWORD, freePort, signInAdmin, startServer, until } from './harness.mjs'

// Saved pages in S3 instead of on the disk, with the Silo from compose.yaml. Needs Docker.

const image = execFileSync(
  'docker',
  ['compose', '--profile', 's3', '-f', 'compose.yaml', 'config', '--images'],
  {
    cwd: new URL('..', import.meta.url),
    encoding: 'utf8',
  },
)
  .split('\n')
  .find(name => name.includes('silo'))
const KEYS = ['quell-test', 'a secret "with" quotes']
let name
let server

beforeAll(async () => {
  const port = await freePort()
  name = `quell-silo-${port}`
  const vars = ['-e', `MINIO_ROOT_USER=${KEYS[0]}`, '-e', `MINIO_ROOT_PASSWORD=${KEYS[1]}`]
  const args = ['run', '--rm', '--name', name, '--network', 'host', ...vars, image]
  spawn('docker', [...args, 'server', '/data', '--address', `127.0.0.1:${port}`], { stdio: 'ignore' })
  // Started before Silo answers: the entrypoint has to wait for it and create the bucket.
  server = await startServer({
    S3_ENDPOINT: `http://127.0.0.1:${port}`,
    S3_BUCKET: 'quell',
    S3_ACCESS_KEY: KEYS[0],
    S3_SECRET_KEY: KEYS[1],
  })
})
afterAll(async () => {
  await server?.stop()
  if (name) execFileSync('docker', ['stop', '-t', '1', name], { stdio: 'ignore' })
})

it('keeps saved pages in Silo', async () => {
  await (await signInAdmin(server)).createUser('mia@example.com')
  const mia = await ServerSession.login(server.baseUrl, 'mia@example.com', PASSWORD)
  const url = 'https://example.com/long-read'
  await saveToServer(mia, { url, title: 'Long read' })
  await mia.putSnapshot(url, '<p>Größe</p>')
  const { snapshots } = await syncWithServer({}, mia)
  expect(await mia.getSnapshot(snapshots.get(url))).toBe('<p>Größe</p>')

  // Really there: with Silo gone, so is the page.
  execFileSync('docker', ['stop', '-t', '1', name], { stdio: 'ignore' })
  await until(
    () =>
      mia.getSnapshot(snapshots.get(url)).then(
        () => false,
        () => true,
      ),
    'Silo to be gone',
  )
  name = null
})
