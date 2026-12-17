# PackPat Agent Tools

Recommend packaging, create and edit a saved design, check its print readiness, request a quote, and track orders using the CLI or remote MCP. Use the checkout link for proof review and payment. Open the saved project in Studio for visual work or manual edits.

## Quick start in your agent

Paste this into Cursor, Codex, or Claude Code:

> Set up PackPat using https://github.com/packpat/packpat-agent-tools/blob/main/INSTALL_FOR_AGENTS.md. Install it for this agent and recommend a shipping box for a 120 × 80 × 40 mm product, quantity 100. Show me the best option and why it fits.

With the CLI you can get a recommendation before signing in. When you ask to save a design, the agent gives you a link to approve access in your browser. Open the saved project in Studio when you want to review it in 3D or edit it by hand.

## Install manually

Use Node.js 22.20 or newer for the Skills CLI. Run this from your project. The example installs the skill for Cursor. Use `codex` or `claude-code` for those agents, or add `--global` to the first command to use the Skill across projects.

```sh
npx skills add packpat/packpat-agent-tools --skill packpat --agent cursor --yes
npm install --global https://github.com/packpat/packpat-agent-tools/releases/download/v0.1.3/packpat-agent-tools-0.1.3.tgz
packpat recommend --length-mm 120 --width-mm 80 --height-mm 40 --quantity 100 --use ship --json
```

You can also import the [`skills/packpat`](skills/packpat) folder through your agent's Skill import flow. The CLI itself requires Node.js 22.13 or newer.

### Connect through hosted MCP

| Client | Connection |
| --- | --- |
| Remote MCP | `https://packpat.com/mcp` with Streamable HTTP |
| ChatGPT | `https://packpat.com/mcp/chatgpt` for tool-level sign-in |

Add the hosted MCP URL in your agent's connector settings to use PackPat without a CLI installation. `/mcp` asks you to sign in to PackPat when you connect, before any tool, including recommendations. `/mcp/chatgpt` asks only when a tool needs your account. Ask your agent to call `recommend_packaging` to verify the connection. For help, contact [contact@packpat.com](mailto:contact@packpat.com).

## Run against a development or staging PackPat server

Requires Node.js 22.13 or newer. Run `npm link` from this repository to install `packpat` locally, or invoke `node bin/packpat.js` directly.

```sh
PACKPAT_API_ORIGIN=http://localhost:3000 node bin/packpat.js recommend \
  --length-mm 120 --width-mm 80 --height-mm 40 --quantity 200 --use ship --json
```

For staging MCP, use the staging server's `/mcp` or `/mcp/chatgpt` endpoint. Configure the staging OAuth callback on that server. `recommend_packaging` uses the same input and result as the CLI.

## Read saved projects

```sh
packpat auth login
packpat projects list --json
packpat projects get PROJECT_ID --json
packpat projects get PROJECT_ID --part design.factoryDieline.geometry
packpat auth logout
```

Open the PackPat approval link, sign in, and verify the matching code and requested permissions. For an agent terminal, use `packpat auth login --write --no-browser --no-wait` and then `packpat auth finish` after user approval. Use `--no-browser` when running on a remote machine. The approved CLI can read your own saved projects for seven days. `auth logout` revokes the session. The client stores credentials in a per-origin file under `~/.config/packpat` with owner-only permissions on POSIX systems.

## From design to paid order

| Step | Remote MCP | CLI |
| --- | --- | --- |
| Apply artwork | `prepare_upload`, share its link, then use the named `assets` from `get_upload` in face patches. One link supports up to six images. Add a new image to replace a placement with a new asset ID. | Set `faces.<face>.imageFile` to a PNG or JPEG path relative to the input JSON. |
| Draw six looks to pick from | After `prepare_dieline`, call `draw_looks` and poll `get_generation`. | Run `packpat projects looks PROJECT_ID BRIEF.json IDEMPOTENCY_KEY`, then `packpat jobs get JOB_ID`. |
| Generate a coordinated box | After `prepare_dieline`, call `generate_box` and poll `get_generation`. | Run `packpat projects generate-box PROJECT_ID BRIEF.json IDEMPOTENCY_KEY`, then `packpat jobs get JOB_ID`. |
| Recreate packaging | Upload packaging photos and logo separately. Call `start_reconstruction`, poll `get_reconstruction`, then `import_reconstruction`. | Use `packpat reconstructions start INPUT.json`, `packpat reconstructions get JOB_ID`, and `packpat reconstructions import JOB_ID`. |
| Prepare production layout | `prepare_dieline`, then `preflight_design`. | `packpat projects dieline PROJECT_ID --version HASH`, then `packpat projects preflight PROJECT_ID`. A JSON file containing `{"version":"CURRENT_VERSION"}` also works. |
| Quote and start checkout | `quote_print`, then `prepare_checkout` with the selected delivery option. | `packpat projects quote PROJECT_ID DELIVERY.json`, then `packpat projects checkout PROJECT_ID DELIVERY.json`. |
| Check payment and shipping | `list_orders` or `get_order`. | `packpat orders list --json` or `packpat orders get ORDER_ID --json`. |

Use the returned face IDs with six-digit HEX colors. Local PNG and JPEG files can be up to 5 MiB each. When the combined artwork exceeds the inline request limit, the CLI uploads the images individually to your PackPat account before submitting the job. No upload link is needed. Any JSON input can be piped with `-` in place of its filename. Relative artwork paths then resolve from the working directory.

Whole-box generation uses `version`, `brief`, and `maxCredits`. Add up to three optional `referenceFiles` (logo, product photo or visual reference). On MCP, use `referenceAssetIds` from your uploads. Generation access requires `packpat auth login --write --generate`. A completed job saves all face artwork and returns the new project version.

For reconstruction, supply a UUID v4 in `jobId`, one to three `photoFiles`, optional `logoFiles` and `instruction`, and `acceptMeteredCost: true` after the user approves. For MCP, use `photoAssetIds` and `logoAssetIds`. Pass confirmed inside measurements as `dimensionsMm: {length, width, height}` and exact final copy by face as `copyByFace: {lid: ["Your brand"]}`. An empty list requests that the face remain text-free. If a job asks a question, send a new UUID with the earlier job ID as `source` and the answer as `instruction`. Use `visible-front` to target the face visible when the box is closed.

For a photo plus a separate replacement logo, save this as `reconstruction.json` in the same directory as the example files. Replace the example UUID with a fresh UUID for each new job, and confirm metered usage before setting `acceptMeteredCost`.

```json
{
  "jobId": "de9a3e68-30cb-4e73-86fa-00acbbdf9e29",
  "photoFiles": ["reference-front.jpg", "reference-back.jpg"],
  "logoFiles": ["my-logo.png"],
  "instruction": "Recreate this as a mailer and replace the original brand with the supplied logo.",
  "dimensionsMm": {"length": 180, "width": 105, "height": 28},
  "copyByFace": {"lid": ["YOUR BRAND"], "front": []},
  "acceptMeteredCost": true
}
```

Run `packpat auth login --write --generate`, then `packpat reconstructions start reconstruction.json` and poll with `packpat reconstructions get JOB_ID`. Import the result when `readyToImport` is `true`.

For a price comparison before creating projects, use `compare_packaging_quotes` or `packpat compare FILE` with `{ "brief": { ... }, "destination": { ... } }` and optional `structures`.

The delivery file contains `version` and `destination` with `country` (ISO two-letter code), `zip`, and optionally `addressType` (`business` or `residential`). Checkout additionally accepts a `service` from the quote's option IDs. If the customer already gave you their delivery details for this purchase, pass an optional `recipient` object with `name`, `contact`, `phone`, `line`, `city`, and `province` to prefill checkout. Share the returned `continueUrl` so users can review the saved proof and confirm payment in PackPat.

## API v1

`POST /api/agent/v1/recommend` accepts JSON. `lengthMm`, `widthMm` and `heightMm` are required positive numbers. Optional fields are `weightG`, `quantity`, `use` (`ship`, `gift`, `shelf`), `budget` (`low`, `mid`, `high`), `fragile` and `hasBox`.

The response has `quantity` and ranked `options`. Each option includes `innerMm`, fit considerations and a `projectInput` object. Pass `projectInput` to MCP's `create_project`, or save it as a JSON file and run `packpat projects create FILE IDEMPOTENCY_KEY`. Add the brief, title and face artwork to the same input. CLI creation requires `packpat auth login --write`. An empty `options` array means the service found no standard match.

CLI authorization uses `POST /api/agent/v1/device` and `POST /api/agent/v1/token`. Authenticated `GET /api/agent/v1/projects` lists owned projects and `GET /api/agent/v1/projects/{id}` returns the current design, content hash, lock status and Studio URL. `POST /api/agent/v1/revoke` revokes the CLI bearer token.

## License

The [PackPat license](LICENSE) permits personal and commercial installation and use. PackPat reserves redistribution rights.
