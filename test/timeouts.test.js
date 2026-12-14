import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const exec = promisify(execFile);
// Report each deadline the CLI sets, so the test does not have to wait for one to pass.
const spy = 'data:text/javascript,const make=AbortSignal.timeout.bind(AbortSignal);AbortSignal.timeout=ms=>{process.stderr.write("timeout="+ms+"\\n");return make(ms)}';

test('requests that carry pictures or make the server process them wait two minutes, reads wait 15 seconds', async t => {
  const root = await mkdtemp(join(tmpdir(), 'packpat-timeout-test-'));
  const server = createServer(async (request, response) => {
    for await (const _ of request) { /* drain */ }
    response.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(root, { recursive: true, force: true }); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  await writeFile(join(root, createHash('sha256').update(origin).digest('hex') + '.json'),
    JSON.stringify({ token: 'test-token', expiresAt: Date.now() + 60000 }));
  const input = join(root, 'input.json');
  await writeFile(input, '{}');
  const deadlines = async args => {
    const run = await exec(process.execPath, ['--import', spy, new URL('../bin/packpat.js', import.meta.url).pathname, ...args], {
      env: { ...process.env, PACKPAT_API_ORIGIN: origin, PACKPAT_CONFIG_DIR: root },
    }).catch(error => error); // the empty reply may not satisfy the command; the deadline is set before it arrives
    return [...run.stderr.matchAll(/timeout=(\d+)/g)].map(match => Number(match[1]));
  };
  const slow = [
    ['projects', 'create', input, 'key-1'], ['projects', 'edit', 'p1', input], ['projects', 'quote', 'p1', input],
    ['projects', 'checkout', 'p1', input], ['projects', 'dieline', 'p1', input], ['projects', 'generate', 'p1', input, 'key-2'],
    ['projects', 'generate-box', 'p1', input, 'key-3'], ['reconstructions', 'start', input], ['reconstructions', 'import', 'j1'],
  ];
  const quick = [['projects', 'list'], ['projects', 'get', 'p1'], ['projects', 'studio', 'p1'], ['reconstructions', 'get', 'j1'], ['jobs', 'get', 'j1']];
  for (const args of slow) assert.deepEqual(await deadlines(args), [120_000], args.slice(0, 2).join(' '));
  for (const args of quick) assert.deepEqual(await deadlines(args), [15_000], args.slice(0, 2).join(' '));
});
