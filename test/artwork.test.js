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
const digest = value => createHash('sha256').update(value).digest('hex');

test('the CLI uploads oversized image batches individually and keeps small requests inline', async t => {
  const root = await mkdtemp(join(tmpdir(), 'packpat-artwork-test-'));
  const actions = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const path = request.url;
    response.setHeader('Content-Type', 'application/json');
    if (path.endsWith('/assets')) {
      const assetId = digest(bytes).slice(0, 32);
      actions.push({ path, size: bytes.length, type: request.headers['content-type'], assetId });
      response.writeHead(201).end(JSON.stringify({ assetId }));
      return;
    }
    const { brief, jobId, referenceImages, referenceAssetIds, photoAssetIds, logoAssetIds } = JSON.parse(bytes);
    actions.push({ path, brief, jobId, referenceImages, referenceAssetIds, photoAssetIds, logoAssetIds });
    response.writeHead(202).end(JSON.stringify({ id: jobId || 'test-job', state: 'queued' }));
  });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(root, { recursive: true, force: true }); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  await writeFile(join(root, digest(origin) + '.json'), JSON.stringify({ token: 'test-token', expiresAt: Date.now() + 60000 }));
  const imageSize = 5 * 1024 * 1024;
  for (const [file, size, value] of [['small.png', 8, 1], ['front.jpg', imageSize, 2], ['back.jpg', imageSize, 3], ['side.jpg', imageSize, 4], ['logo.png', imageSize, 5]]) {
    await writeFile(join(root, file), Buffer.alloc(size, value));
  }
  const send = async (input, command, tail = []) => {
    const path = join(root, 'input.json');
    await writeFile(path, JSON.stringify(input));
    return exec(process.execPath, [new URL('../bin/packpat.js', import.meta.url).pathname, ...command, path, ...tail], {
      env: { ...process.env, PACKPAT_API_ORIGIN: origin, PACKPAT_CONFIG_DIR: root },
    });
  };
  const generate = files => send({ brief: 'Tea', version: 'v1', maxCredits: 2, referenceFiles: files }, ['projects', 'generate-box', 'test-project'], ['example-request']);
  await generate(['small.png']);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].referenceImages.length, 1);
  actions.length = 0;
  await generate(['front.jpg', 'logo.png']);
  const [front, logo, generation] = actions;
  assert.deepEqual([front.size, logo.size], [imageSize, imageSize]);
  assert.deepEqual([front.type, logo.type], ['image/jpeg', 'image/png']);
  assert.deepEqual(generation.referenceAssetIds, [front.assetId, logo.assetId]);
  assert.equal(generation.referenceImages, undefined);

  actions.length = 0;
  const reconstruction = { jobId: '6c34a2ca-55ca-4f99-8d6d-e10e24db2d83', acceptMeteredCost: true,
    photoFiles: ['front.jpg', 'back.jpg', 'side.jpg'], logoFiles: ['logo.png'] };
  await send(reconstruction, ['reconstructions', 'start']);
  const first = actions.at(-1);
  assert.equal(first.photoAssetIds.length, 3);
  assert.equal(first.logoAssetIds.length, 1);
  assert.equal(first.photoAssetIds[0], front.assetId);
  assert.equal(first.logoAssetIds[0], logo.assetId);
  await send(reconstruction, ['reconstructions', 'start']);
  assert.deepEqual(actions.at(-1), first);
});
