# Install PackPat for your agent

Use this guide when the user asks you to set up PackPat. For Cursor, Codex, or Claude Code with terminal access, install the Skill and CLI. If the user asks for MCP or your host only supports a connector, use the [hosted MCP instructions](README.md#connect-through-hosted-mcp).

## 1. Install the Skill and CLI

Check `node --version`. The Skills CLI requires Node.js 22.20 or newer. Run from the user's project and set `PACKPAT_SKILL_AGENT` to the agent you're running in. Use `cursor`, `codex`, or `claude-code`. Add `--global` to the Skill install if the user wants it across projects.

```sh
PACKPAT_SKILL_AGENT=cursor # Use codex or claude-code when applicable.
npx skills add packpat/packpat-agent-tools --skill packpat --agent "$PACKPAT_SKILL_AGENT" --yes
npm install --global https://github.com/packpat/packpat-agent-tools/releases/download/v0.1.2/packpat-agent-tools-0.1.2.tgz
packpat --help
```

If the skill does not appear in the current session after installation, start a new agent session when the host requires it. If the shell cannot find `packpat`, rerun it from the global npm bin directory or add that directory to the shell's PATH.

## 2. Verify with a free recommendation

Use the user's dimensions and use case when provided. Otherwise, run this read-only example:

```sh
packpat recommend --length-mm 120 --width-mm 80 --height-mm 40 --quantity 100 --use ship --json
```

Confirm that PackPat returned an `options` array and summarize the best fit. This check requires no sign-in and creates no project, order, or design-credit charge.

## 3. Connect the account when the task needs it

For saved projects or order status, first try the requested read-only command with the existing session. If sign-in is needed, start it with:

```sh
packpat auth login --no-browser --no-wait
```

Add `--write` when the user asks you to save or edit a project. Request `--generate` only for an authorized task that uses design credits. Show the user the PackPat approval link and matching code from the CLI so they can approve in their browser. After approval, finish in the same environment:

```sh
packpat auth finish
packpat projects list --json
```

A successful response, including an empty project list, verifies the connection. If approval is still pending, wait for the user to confirm and retry `auth finish`. If the code expired, start a new sign-in.

For the user's next task, follow the [PackPat Skill](skills/packpat/SKILL.md). Use the saved project's Studio link for 3D review or manual edits.
