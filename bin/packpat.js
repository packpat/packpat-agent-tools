#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { compare, auth, credits, jobs, orders, projects, reconstructions } from './account.js';

const help = `Usage: packpat recommend --length-mm N --width-mm N --height-mm N [options]
       packpat auth login [--no-browser] [--no-wait] [--write] [--generate]
       packpat auth finish
       packpat auth logout
       packpat projects list [--json]
       packpat projects get PROJECT_ID [--json] [--full]
       packpat projects preview PROJECT_ID [FOLDER]
       packpat projects create BRIEF.json IDEMPOTENCY_KEY
       packpat projects edit PROJECT_ID PATCH.json
       packpat projects preflight PROJECT_ID
       packpat compare BRIEF_AND_DELIVERY.json
       packpat projects quote PROJECT_ID DELIVERY.json
       packpat projects checkout PROJECT_ID DELIVERY.json
       packpat projects studio PROJECT_ID
       packpat projects dieline PROJECT_ID VERSION.json | PROJECT_ID --version HASH
       packpat projects generate PROJECT_ID PROMPT.json IDEMPOTENCY_KEY
       packpat projects generate-box PROJECT_ID BRIEF.json IDEMPOTENCY_KEY
       packpat reconstructions start INPUT.json
       packpat reconstructions get JOB_ID
       packpat reconstructions import JOB_ID
       packpat credits
       packpat jobs get JOB_ID
       packpat orders list [--json]
       packpat orders get ORDER_ID [--json]

Options:
  --use ship|gift|shelf    Intended use (default: ship)
  --quantity N             Requested quantity (default: 100)
  --weight-g N             Product weight in grams
  --budget low|mid|high    Budget preference (default: mid)
  --fragile                Product is fragile
  --has-box                Product already has a box
  --json                   Print structured results
  --help                   Show this usage

Run a command with --help to see the JSON it takes. Use - in place of a file to read JSON from stdin.

Set PACKPAT_API_ORIGIN to target a local or staging PackPat server.`;

const delivery = '"destination": {"country": "US", "zip": "94105", "addressType": "residential"}';
const inputs = {
  'projects create': `BRIEF.json: {"structure": "mailer", "lengthMm": 128, "widthMm": 98, "heightMm": 36, "quantity": 100,
  "title"?: text, "brief"?: text, "productDims"?: [l, w, h], "use"?: "ship"|"gift"|"shelf", "weightG"?: n, "fragile"?: bool, "faces"?: {…}}
IDEMPOTENCY_KEY: a new UUID; reuse it only to retry the same request.`,
  'projects edit': `PATCH.json: {"version": "from the last read", "quantity"?: n, "title"?: text, "faces"?: {"top": {"title"?, "subtitle"?, "caption"?,
  "background"?, "ink"?, "accent"?: "#RRGGBB", "imageFile"?: "logo.png", "image"?: null}}}. Free: uses no design credits.`,
  'projects generate-box': `BRIEF.json: {"version": "from projects dieline", "brief": "at most 1000 characters", "maxCredits": approved budget,
  "referenceFiles"?: ["logo.png", "photo.jpg"] (up to 3), "designStyle"?: text, "designDensity"?: text}
IDEMPOTENCY_KEY: a new UUID. Redraws every printable face; then poll packpat jobs get JOB_ID.`,
  'projects preview': 'Writes pictures of the closed box and of each outside face to FOLDER (default packpat-preview) and prints their paths. Free.',
  'projects quote': `DELIVERY.json: {"version": "from projects dieline", ${delivery}}`,
  'projects checkout': `DELIVERY.json: {"version", ${delivery}, "service": "id of a quoted option", "recipient"?: {…}}`,
  compare: `JSON: {"brief": {"lengthMm", "widthMm", "heightMm", "quantity", "use"?}, ${delivery}}`,
};

async function run() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help') return console.log(help);
  if (args.includes('--help')) {
    const key = command === 'compare' ? command : `${command} ${args[0]}`;
    if (command !== 'recommend') return console.log(inputs[key] || help);
  }
  if (command === 'compare') return compare(args);
  if (command === 'auth') return auth(args[0], args.slice(1));
  if (command === 'projects') return projects(args[0], args.slice(1));
  if (command === 'orders') return orders(args[0], args.slice(1));
  if (command === 'credits' && !args.length) return credits();
  if (command === 'reconstructions') return reconstructions(args[0], args.slice(1));
  if (command === 'jobs') return jobs(args[0], args.slice(1));
  if (command !== 'recommend') throw new Error('Unknown command. Run packpat --help.');

  const { values } = parseArgs({ args, options: {
    'length-mm': { type: 'string' }, 'width-mm': { type: 'string' }, 'height-mm': { type: 'string' },
    'weight-g': { type: 'string' }, use: { type: 'string' }, quantity: { type: 'string' },
    budget: { type: 'string' }, fragile: { type: 'boolean' }, 'has-box': { type: 'boolean' },
    json: { type: 'boolean' }, help: { type: 'boolean' },
  } });
  if (values.help) return console.log(help);
  const required = ['length-mm', 'width-mm', 'height-mm'];
  if (!required.every(key => Number.isFinite(Number(values[key])) && Number(values[key]) > 0)) {
    throw new Error('Provide --length-mm, --width-mm and --height-mm as positive numbers.');
  }
  const body = {
    lengthMm: Number(values['length-mm']), widthMm: Number(values['width-mm']), heightMm: Number(values['height-mm']),
    use: values.use, budget: values.budget, fragile: values.fragile, hasBox: values['has-box'],
  };
  for (const [flag, key] of [['weight-g', 'weightG'], ['quantity', 'quantity']]) {
    if (values[flag] === undefined) continue;
    if (!values[flag].trim() || !Number.isFinite(Number(values[flag]))) throw new Error(`Provide a number for --${flag}.`);
    body[key] = Number(values[flag]);
  }

  const url = new URL('/api/agent/v1/recommend', process.env.PACKPAT_API_ORIGIN || 'https://packpat.com');
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(result?.options)) {
    throw new Error(result?.error || `PackPat recommendation unavailable (HTTP ${response.status}).`);
  }
  if (values.json) return console.log(JSON.stringify(result, null, 2));
  if (!result.options.length) return console.log('No standard PackPat box matches those dimensions.');
  for (const { name, innerMm, structure } of result.options) {
    console.log(`${name} · ${innerMm.length} × ${innerMm.width} × ${innerMm.height} mm inside (${structure})`);
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
