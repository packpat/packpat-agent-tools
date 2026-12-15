import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';

const base = '/api/agent/v1';
const clientId = 'packpat-cli';
const deviceGrant = 'urn:ietf:params:oauth:grant-type:device_code';

function accountOrigin() {
  const target = new URL(process.env.PACKPAT_API_ORIGIN || 'https://packpat.com');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
  if (target.protocol !== 'https:' && !(local && target.protocol === 'http:')) throw new Error('Account access requires HTTPS. Local development can use loopback HTTP.');
  return target.origin;
}

function credentialFile(origin) {
  const directory = process.env.PACKPAT_CONFIG_DIR || join(homedir(), '.config', 'packpat');
  return { directory, file: join(directory, `${createHash('sha256').update(origin).digest('hex')}.json`) };
}

async function readCredential(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function writePrivate(origin, file, data) {
  const { directory } = credentialFile(origin);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}`;
  try {
    await writeFile(temporary, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function request(origin, path, { token, form, data, image, method, key, timeout = 15_000 } = {}) {
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (data) headers.set('Content-Type', 'application/json');
  if (image) headers.set('Content-Type', image.type);
  if (key) headers.set('Idempotency-Key', key);
  const result = await fetch(new URL(`${base}/${path}`, origin), {
    method: method || (form || data || image ? 'POST' : 'GET'),
    body: form ? new URLSearchParams(form) : image ? image.bytes : data && JSON.stringify(data), headers,
    redirect: 'error', signal: AbortSignal.timeout(timeout),
  });
  const body = await result.json().catch(() => null);
  return { result, body };
}

function openBrowser(url) {
  const command = { darwin: 'open', linux: 'xdg-open' }[process.platform];
  if (!command) return;
  const child = spawn(command, [url], { stdio: 'ignore', detached: true });
  child.on('error', () => {});
  child.unref();
}

export async function auth(command, args) {
  if (!['login', 'finish', 'logout'].includes(command) ||
      (command === 'login' ? args.some(arg => !['--no-browser', '--no-wait', '--write', '--generate'].includes(arg)) : args.length)) {
    throw new Error('Use packpat auth login, packpat auth finish, or packpat auth logout. See --help.');
  }
  const origin = accountOrigin();
  const { file } = credentialFile(origin);
  const pendingFile = file + '.pending';
  const previous = await readCredential(file);
  if (command === 'logout') {
    if (previous?.token) {
      const { result } = await request(origin, 'revoke', { token: previous.token, method: 'POST' });
      if (!result.ok) throw new Error(`Could not revoke the PackPat session (HTTP ${result.status}).`);
      await rm(file, { force: true });
    }
    await rm(pendingFile, { force: true });
    return console.log('Signed out of PackPat CLI.');
  }

  let pending;
  if (command === 'finish') {
    pending = await readCredential(pendingFile);
    if (!pending || pending.deadline <= Date.now()) throw new Error('Run packpat auth login --no-wait first.');
  } else {
    const scope = ['projects:read', 'orders:read', args.includes('--write') && 'projects:write',
      args.includes('--generate') && 'credits:spend'].filter(Boolean);
    const started = await request(origin, 'device', { form: { client_id: clientId, scope: scope.join(' ') } });
    if (!started.result.ok || !started.body?.device_code) throw new Error(started.body?.error || 'Could not start PackPat sign-in.');
    const grant = started.body;
    const verifyUrl = new URL(grant.verification_uri_complete || grant.verification_uri);
    if (verifyUrl.origin !== origin) throw new Error('PackPat returned a confirmation link for a different origin.');
    pending = { device: grant.device_code, scope, interval: grant.interval, deadline: Date.now() + grant.expires_in * 1000 };
    await writePrivate(origin, pendingFile, pending);
    console.log(`Open ${verifyUrl.href} and confirm this code: ${grant.user_code}`);
    if (!args.includes('--no-browser')) openBrowser(verifyUrl.href);
    if (args.includes('--no-wait')) return console.log('After approval, run packpat auth finish.');
  }

  let interval = pending.interval;
  while (Date.now() < pending.deadline) {
    if (command === 'login') await setTimeout(interval * 1000);
    const { result, body } = await request(origin, 'token', { form: { client_id: clientId, grant_type: deviceGrant, device_code: pending.device } });
    if (result.ok && body?.access_token) {
      const granted = (body.scope || '').split(' ');
      await writePrivate(origin, file, { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 });
      await rm(pendingFile, { force: true });
      if (previous?.token) {
        try {
          const revoked = await request(origin, 'revoke', { token: previous.token, method: 'POST' });
          if (!revoked.result.ok) throw new Error('Revocation failed');
        } catch {
          console.error('The previous CLI session could not be revoked and will expire on its own.');
        }
      }
      console.log(`Connected scopes: ${granted.join(', ')}`);
      const missing = pending.scope.filter(scope => !granted.includes(scope));
      if (missing.length) throw new Error(`Approval did not grant ${missing.join(', ')}. Run login again if you need that access.`);
      return;
    }
    if (!['slow_down', 'authorization_pending'].includes(body?.error)) throw new Error(body?.error || 'Could not complete PackPat sign-in.');
    if (command === 'finish') throw new Error('Approval is pending. Approve in your browser, then try packpat auth finish again in a few seconds.');
    if (body.error === 'slow_down') interval += 5;
  }
  throw new Error('The sign-in code expired. Run packpat auth login again.');
}

export async function projects(command, args) {
  return accountAction('projects', command, args);
}

export async function orders(command, args) {
  return accountAction('orders', command, args);
}

export async function compare(args) { return accountAction('comparisons', 'quote', args); }
export async function credits() { return accountAction('credits', 'list', []); }
export async function jobs(command, args) { return accountAction('jobs', command, args); }
export async function reconstructions(command, args) { return accountAction('reconstructions', command, args); }

async function loadInput(file) {
  let source;
  if (file === '-') {
    source = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) source += chunk;
  } else source = await readFile(file, 'utf8');
  const data = JSON.parse(source);
  const readImage = async (name) => {
    const filePath = resolve(file === '-' ? process.cwd() : dirname(file), name);
    const format = { '.png': 'png', '.jpeg': 'jpeg', '.jpg': 'jpeg' }[extname(filePath).toLowerCase()];
    if (!format) throw new Error('Use PNG or JPEG for local images.');
    const image = await readFile(filePath);
    if (image.length > 5 * 1024 * 1024) throw new Error('Images must be 5 MB or less.');
    return `data:image/${format};base64,${image.toString('base64')}`;
  };
  for (const face of Object.values(data.faces || {})) {
    if (!face.imageFile) continue;
    face.image = await readImage(face.imageFile);
    delete face.imageFile;
  }
  for (const [files, images] of [['referenceFiles', 'referenceImages'], ['photoFiles', 'photoImages'], ['logoFiles', 'logoImages']]) {
    if (!Object.hasOwn(data, files)) continue;
    if (!Array.isArray(data[files]) || data[files].length > 3 || data[files].some(name => typeof name !== 'string')) {
      throw new Error(`Provide up to three paths in ${files}.`);
    }
    if (Object.hasOwn(data, images)) throw new Error(`Choose ${files} or ${images}.`);
    data[images] = await Promise.all(data[files].map(readImage));
    delete data[files];
  }
  return data;
}

async function fitArtworkRequest(origin, token, data, collection, command) {
  const writesArtwork = collection === 'reconstructions' && command === 'start'
    || collection === 'projects' && ['create', 'edit', 'generate-box'].includes(command);
  if (!writesArtwork || !data) return data;
  const limit = (collection === 'reconstructions' ? 16 : 8) * 1024 * 1024;
  if (Buffer.byteLength(JSON.stringify(data)) <= limit) return data;

  async function upload(value) {
    const match = typeof value === 'string' && /^data:(image\/(?:png|jpeg));base64,([a-z0-9+/=]+)$/i.exec(value);
    if (!match) throw new Error('Use a PNG or JPEG for each image.');
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length > 5 * 1024 * 1024) throw new Error('Images must be 5 MiB or less.');
    const { result, body } = await request(origin, 'assets', { token, image: { type: match[1].toLowerCase(), bytes }, timeout: 60_000 });
    if (result.status === 404) throw new Error('This PackPat server does not support separate image uploads. Reduce the total image size or use uploaded asset IDs.');
    if (!result.ok || typeof body?.assetId !== 'string') throw new Error(body?.error || `PackPat image upload failed (HTTP ${result.status}).`);
    return body.assetId;
  }

  for (const face of Object.values(data.faces || {})) {
    if (!face.image) continue;
    if (face.assetId !== undefined) throw new Error('Choose either an image or assetId for each face.');
    face.assetId = await upload(face.image);
    delete face.image;
  }
  for (const group of ['reference', 'photo', 'logo']) {
    const images = data[`${group}Images`];
    if (images === undefined) continue;
    const existing = data[`${group}AssetIds`] ?? [];
    if (!Array.isArray(images) || !Array.isArray(existing) || existing.length + images.length > 3) {
      throw new Error(`Provide up to three ${group} images or asset IDs.`);
    }
    const ids = [...existing];
    for (const image of images) ids.push(await upload(image));
    data[`${group}AssetIds`] = ids;
    delete data[`${group}Images`];
  }
  if (Buffer.byteLength(JSON.stringify(data)) > limit) throw new Error('This request is too large. Reduce the input and retry.');
  return data;
}

// A saved design carries every picture inline, megabytes of text that bury the answer an agent asked for.
function withoutPictureData(value) {
  if (typeof value === 'string') return value.startsWith('data:') ? `(picture, ${Math.round(value.length * .75 / 1024)} KB, left out: use --full)` : value;
  if (Array.isArray(value)) return value.map(withoutPictureData);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutPictureData(item)]));
  return value;
}

async function savePreview(body, id, folder) {
  const directory = resolve(folder || 'packpat-preview');
  await mkdir(directory, { recursive: true });
  const files = {};
  for (const image of body.images || []) {
    // The version is in the name so a chat that remembers pictures by address shows the new one after a change.
    const file = join(directory, `${id.slice(0, 11)}-${String(body.version).slice(0, 8)}-${image.name.replace(/[^\w-]/g, '')}.jpg`);
    await writeFile(file, Buffer.from(image.data, 'base64'));
    files[image.name] = file;
  }
  console.log(JSON.stringify({ version: body.version, files, studioUrl: body.studioUrl }, null, 2));
}

async function accountAction(collection, command, args) {
  const json = args.includes('--json');
  const full = args.includes('--full');
  const operands = args.filter(arg => arg !== '--json' && arg !== '--full');
  const folder = command === 'preview' && operands.length === 2 ? operands.pop() : null;
  const inlineVersion = command === 'dieline' && operands[1] === '--version';
  if (inlineVersion && (operands.length !== 3 || !/^[a-f0-9]{64}$/.test(operands[2]))) throw new Error('Provide the current project version.');
  const version = inlineVersion ? operands.pop() : null;
  const formats = {
    comparisons: { quote: 1 }, credits: { list: 0 }, jobs: { get: 1 }, reconstructions: { start: 1, get: 1, import: 1 }, orders: { list: 0, get: 1 },
    projects: { list: 0, get: 1, create: 2, edit: 2, preflight: 1, preview: 1, quote: 2, checkout: 2, studio: 1, dieline: 2, generate: 3, 'generate-box': 3 },
  }[collection];
  if (!Object.hasOwn(formats, command) || operands.length !== formats[command]) throw new Error('See packpat --help for command arguments.');
  const [first, second, third] = operands;
  const comparison = collection === 'comparisons';
  const id = !['create', 'start'].includes(command) && !comparison ? first : null;
  if (id && !/^[\w-]{1,40}$/.test(id)) throw new Error('Invalid PackPat ID.');
  const origin = accountOrigin();
  const credential = await readCredential(credentialFile(origin).file);
  if (!credential?.token || credential.expiresAt <= Date.now()) throw new Error('Run packpat auth login first.');
  const path = comparison ? collection : [collection, id, ...(['preflight', 'preview', 'quote', 'checkout', 'studio', 'dieline', 'generate', 'generate-box', 'import'].includes(command) ? [command] : [])].filter(Boolean).join('/');
  const data = version ? { version } : (['create', 'start'].includes(command) || comparison) ? await loadInput(first) : second ? await loadInput(second) : undefined;
  if (command === 'generate-box' && typeof data?.brief === 'string' && data.brief.trim().length > 1000) {
    throw new Error(`Shorten the brief to 1000 characters or fewer (it has ${data.brief.trim().length}). Nothing was charged.`);
  }
  // Requests that carry pictures, or make the server process them, get as long as the other slow ones.
  const slow = ['preview', 'dieline', 'quote', 'checkout', 'generate', 'generate-box', 'create', 'edit', 'start', 'import'];
  const { result, body } = await request(origin, path, {
    token: credential.token, data: await fitArtworkRequest(origin, credential.token, data, collection, command),
    method: command === 'edit' ? 'PATCH' : ['studio', 'import'].includes(command) ? 'POST' : undefined,
    key: command === 'create' ? second : ['generate', 'generate-box'].includes(command) ? third : undefined,
    timeout: slow.includes(command) ? 120_000 : undefined,
  });
  if (!result.ok || !body) {
    if (json && body) console.error(JSON.stringify(body));
    throw new Error(body?.error || `PackPat request failed (HTTP ${result.status}).`);
  }
  if (command === 'preview') return savePreview(body, id, folder);
  if (collection === 'projects' && command === 'get' && json && !full) return console.log(JSON.stringify(withoutPictureData(body), null, 2));
  if (json || ['credits', 'jobs', 'reconstructions'].includes(collection) || !['list', 'get'].includes(command)) return console.log(JSON.stringify(body, null, 2));
  const rows = id ? [body] : body[collection];
  if (!rows.length) return console.log(`No saved PackPat ${collection}.`);
  for (const row of rows) {
    const status = collection === 'orders' ? [row.status, row.paymentStatus, row.tracking?.carrier, row.tracking?.number].filter(Boolean).join(' · ') : '';
    console.log(`${row.id}\t${row.title || 'Untitled'}${status ? ' · ' + status : ''}\n${row.studioUrl || row.orderUrl}`);
  }
}
