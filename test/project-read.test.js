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

test('projects get leaves a ref for large parts and --part reads one', async t => {
  const root = await mkdtemp(join(tmpdir(), 'packpat-read-test-'));
  const geometry = { entities: [{ x: 1, y: 2 }] };
  const body = { id: 'test-project', version: 'v1', design: { length: 1, factoryDieline: { code: 'F1', geometry }, faces: { top: {} } } };
  const server = createServer((request, response) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)));
  server.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(root, { recursive: true, force: true }); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  await writeFile(join(root, createHash('sha256').update(origin).digest('hex') + '.json'), JSON.stringify({ token: 'test-token', expiresAt: Date.now() + 60000 }));
  const get = async (...flags) => JSON.parse((await exec(process.execPath, [new URL('../bin/packpat.js', import.meta.url).pathname, 'projects', 'get', 'test-project', ...flags], {
    env: { ...process.env, PACKPAT_API_ORIGIN: origin, PACKPAT_CONFIG_DIR: root },
  })).stdout);

  const short = await get('--json');
  assert.equal(short.design.factoryDieline.code, 'F1');
  assert.equal(short.design.factoryDieline.geometry.ref, 'design.factoryDieline.geometry');
  assert.equal(short.design.wholeBoxArtwork, undefined);
  assert.deepEqual(await get('--part', short.design.factoryDieline.geometry.ref), { version: 'v1', ref: 'design.factoryDieline.geometry', value: geometry });
  assert.deepEqual((await get('--json', '--full')).design.factoryDieline.geometry, geometry);
  await assert.rejects(get('--part', 'design.constructor'), /has no design\.constructor/);
});
