---
name: packpat
description: Recommend, design, quote and order custom packaging in PackPat, or check a PackPat order using remote MCP or CLI.
---

# PackPat packaging

## Guide the customer

The customer is usually not a packaging expert. Lead them in this order: agree on the box, agree on the look, show the box, adjust, price, hand off to order. Reply in their language, without packaging jargon.

**How to talk**
- Keep replies short. No commands, IDs, version strings or JSON in chat, and no running commentary on tool calls. Before a slow step say one sentence, then stay quiet until it is done.
- Infer what you can from their words and pictures, and say what you assumed.
- Ask only what changes the box or the price, at most three questions at once, each with a few labeled choices and a way to answer "other". If the host has a multiple-choice question tool, use it.
- End each step with the two or three things they can do next, marking which are free and which cost credits.

**The flow**
1. **Box.** Get product size and weight, how many go in one box and how they sit, quantity, and the destination country. Never quote to the example address in this file. Recommend one box, say why in a line, give the price, and mention at most two alternatives.
2. **Look, before any credit is spent.** Offer two or three directions in a line each (for example: quiet cream with one small mark, bold solid colour, illustrated pattern), with the exact words that will be printed and where. Let them pick or mix.
3. **Spend only with a yes.** Say which faces change, what it costs and the balance, then wait. One yes covers one run. A retry, including one that fixes your own mistake, needs a new yes.
4. **Show it.** After every change run `preview_design` or `packpat projects preview ID` and show both pictures in your reply (`![box](/absolute/path.jpg)`), then open the files to check them yourself. If the chat cannot display them, give the file paths so they can open them. Describe only what the pictures show, including anything that differs from what they asked: uneven colors, a changed logo, words on a face that should be plain.
5. **Adjust, free first.** `edit_project` / `packpat projects edit` costs no credits: adding words (`title`, `subtitle`, `caption`), text or background colors, and placing a picture file. "Add our website on the side" is a free edit; if they did not say which side, ask. Free edits add layers: they cannot change words, logos or colors already painted into generated artwork, so never promise that.
6. **A generation redraws every printable face.** It cannot change only one face, and PackPat keeps no earlier versions, so it cannot be undone. Say this when you ask. Some panels repeat another panel's artwork (on a mailer the front wall and bottom repeat the back), so do not promise that only those stay plain.
7. **Keep the customer's logo.** A style reference supplies style only: never let its marks, shapes or words replace the logo, and say so in the brief. When the logo must be exact, place the original file with `imageFile` or `assetId`. A transparent logo can look black in some viewers.
8. **Price and order.** Quote to their real country and postcode, show the delivery options in a small table, and share the checkout link only when they choose one. They review and pay on the PackPat website.

**Manual editing.** Share the Studio link for dragging or rotating things by hand. A plain click may open their external browser. If they would rather stay in the app and you have an in-app browser tool, open the link there yourself; they sign in there once.

Use only PackPat MCP tools or CLI commands. Never read the stored sign-in token or call PackPat's web addresses directly; if something is not possible with the tools, tell the customer.

## Tools

Use the connected MCP tools when available. With terminal access, use the PackPat CLI. To connect the CLI from an agent, run `packpat auth login --write --no-browser --no-wait`, share the approval link and code, then run `packpat auth finish` after the user approves. Request `--generate` only when the user wants PackPat to be able to spend design credits.

Get the product dimensions in millimeters, intended use, quantity and any fragility or weight details. Call `recommend_packaging` or `packpat recommend`; explain meaningful fit trade-offs. Use `compare_packaging_quotes` or `packpat compare` for live price comparisons before creating a design. For CLI comparison, pass JSON with `brief` and `destination`. Put `lengthMm`, `widthMm`, `heightMm`, `quantity`, and optionally `use` under `brief`. Use `destination: { "country": "SG", "zip": "018956", "addressType": "business" }` as an example. The supported address types are `business` and `residential`. Supply `-` in place of the file argument to read JSON from stdin.

Use the chosen option's `projectInput` with `create_project` or `packpat projects create FILE IDEMPOTENCY_KEY`. Keep the key on retries. Use the returned `faces` list for outside panel IDs and the saved version for subsequent calls. Find saved designs with `list_projects` or `packpat projects list --json`. Run any command with `--help` for the JSON it takes. Use `get_project` or `packpat projects get ID --json` to refresh a design before `edit_project` or `packpat projects edit`. Each face patch accepts `title`, `subtitle`, and `caption` for text and `background`, `ink`, and `accent` for six-digit `#RRGGBB` colors. In CLI JSON, use `imageFile` directly on the face, for example `"faces": {"top": {"imageFile": "logo.png"}}`. Use `visible-front` for the front seen on a closed box. Use a physical face ID to edit a particular dieline panel. Set `image: null` to remove a placed image. Use Studio for inside print and manual layout.

Use `generate_box` or `packpat projects generate-box ID BRIEF.json KEY` for a cohesive design across all printable panels. Prepare the dieline first. Pass the returned `version`, a `brief` of at most 1000 characters with the exact desired wording, `maxCredits` (the budget the user approved), and up to three logo, product-photo, or style references: uploaded `referenceAssetIds` via MCP or `referenceFiles` (paths) in CLI JSON. Read `get_credits` or `packpat credits` for pricing and poll `get_generation` or `packpat jobs get` until the whole design is saved. Use `generate_image` only for standalone illustrations and apply one with `imageJobId`. To place the customer's unchanged logo as an editable layer, use `assetId` via MCP or `imageFile` via CLI. For command syntax, run `packpat --help`.

For photo reconstruction, request one to three packaging photos and keep the new brand logo or artwork separate. Use `start_reconstruction` with a new UUID v4 and uploaded `photoAssetIds` and optional `logoAssetIds`, or `packpat reconstructions start INPUT.json`. For the CLI the JSON keys are `jobId` (a lowercase UUID v4 from `uuidgen | tr '[:upper:]' '[:lower:]'`), `photoFiles`, optional `logoFiles`, and `instruction` for the customer’s request, including any production box type they explicitly selected. If the user gives all three inside dimensions, pass them in `dimensionsMm` as `{length, width, height}`. Pass the exact final wording of changed faces in `copyByFace` with keys such as `lid` or `front`. Use an empty array to remove all text on that face. Confirm metered usage with the user first and pass `acceptMeteredCost: true`. Poll `get_reconstruction` or `packpat reconstructions get`. If it asks a question, use the same tool with a new UUID and the previous job ID as `source` once the user answers and approves the next run. Import a completed result with `import_reconstruction` or `packpat reconstructions import JOB_ID`.

Run `prepare_dieline` or `packpat projects dieline ID --version HASH`. Take the returned version and run `preflight_design` or `packpat projects preflight ID`. Address blockers before purchase. Use `open_studio` or `packpat projects studio ID` for visual inspection or manual editing. After Studio syncs, read the updated project before editing or quoting again.

Run `quote_print` or `packpat projects quote` with the current version and destination. For CLI quote and checkout, pass top-level `version` and `destination` in the JSON. Add `service` for checkout using the selected quote option’s `id`. If the user already provided recipient details for this purchase, prefill them with `recipient`. Share the returned `continueUrl` for the user to review the proof and pay. Refresh an expired quote before sharing a new checkout link.

Use `list_orders` or `packpat orders list --json` and match `projectId`. Use `get_order` or `packpat orders get ID --json` to report payment, production and tracking status.
