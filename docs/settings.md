# Settings

Open with `/agents` (or `/agents settings`). Save with **Ctrl+S**. Changes apply immediately and never cancel running work.

## Files

| Scope   | Path                                                                                                    |
| ------- | ------------------------------------------------------------------------------------------------------- |
| Global  | `<pi-agent-dir>/subagent-manager/settings.json` (normally `~/.pi/agent/subagent-manager/settings.json`) |
| Project | `<cwd>/.pi/agent/subagent-manager/settings.json` — trusted projects only; overrides global              |

All keys are optional. Defaults:

```json
{
  "subagentMode": "opportunistic",
  "widgetMode": "full",
  "nerdFontIcons": false,
  "loaderStyle": "circle",
  "costDisplay": "off",
  "costValue": "subagents",
  "costIcon": "money",
  "subagentExtensions": "defaults",
  "checklistIntegration": false,
  "housekeepingEnabled": false,
  "housekeepingModel": "",
  "housekeepingThinkingLevel": "low",
  "modelSelection": "pick-first-scoped",
  "toolFiltering": "all-except-blocked",
  "maxLevels": 3,
  "maxConcurrent": 16,
  "maxThreads": 64,
  "threadLimitPolicy": "reap"
}
```

Unknown keys, bad values and symlinked paths produce warnings. An invalid file is ignored as a whole; the previous layer (or defaults) stays in effect.

Other packages' settings (e.g. `.pi/subagents.json`) are never read here.

---

## Subagent Mode (`subagentMode`)

How much the main model is encouraged to delegate.

| Option                    | What it does                                                                                                         | Use when                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `off`                     | Hides subagent tools; injects no guidance. Widget, notifications and import offer are hidden. `/agents` still works. | You want plain pi for a while, without uninstalling.             |
| `opportunistic` (default) | Tools on. Main model delegates only parallelizable or very large tasks; otherwise works directly.                    | Everyday use.                                                    |
| `orchestration`           | Tools on. `/root` delegates **all** execution and only coordinates and synthesizes.                                  | Big multi-part tasks where you want the main context kept clean. |

- Orchestration is a prompt policy, not a tool restriction. Workers don't inherit the root-only rule.
- Agent import needs `opportunistic` (it uses the main thread's file tools).

## Status Widget (`widgetMode`)

Controls the subagent status display above the input box. Choose **Status Widget** in `/agents` settings and save with **Ctrl+S**.

| Option           | Display                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `full` (default) | A compact tree with one row per agent, task/state, metrics and navigation hints.                                                |
| `minimal`        | One line of theme-colored status counts plus cumulative input `↑` / output `↓` tokens for agents currently starting or running. |

Minimal mode groups starting agents with running agents and excludes the main conversation. Token totals exclude completed, stopped, failed and paused agents. The fullscreen tree remains available via `/agents tree` in either mode. Arrow keys at the draft edge walk a fixed line: **tree ← full ← minimal**. With **Full** configured, all three states are reachable: **Right (→)** at the end of the main draft (or in an empty input) collapses full to the one-line minimal view for this session only, without saving preferences; **Left (←)** at the start of the draft first returns minimal to full, and from full opens the tree (only while agents are starting or running). With **Minimal** configured the line is just **tree ← minimal**: Left opens the tree, and Right does nothing because minimal is already the right edge. In the fullscreen tree, **Right** on a leaf row (after folds and descents are exhausted) closes the tree and returns to the widget (full, or minimal if configured). Session startup/switch/reload restores the configured mode.

## [labs] Nerd Font icons (`nerdFontIcons`)

Experimental settings are tagged **[lab]** in their row labels. **[labs] Nerd Font icons** is an on/off toggle, **off by default**. Enable it in `/agents` and save with **Ctrl+S**, or set `"nerdFontIcons": true` in your settings file. Configure a [Nerd Font](https://www.nerdfonts.com/) in your terminal first; unsupported fonts may show boxes or incorrect glyphs. The extension does not install or detect fonts.

When enabled, an agent type’s optional `icon` appears before its readable name in the full widget, thread browsers, live watcher header, and type picker. Starting/running agents show the selected loader **before the original role icon**, never replacing it. Completed, paused, failed, and stopped agents show that loader family's corresponding static state icon before the role icon. Agents without a configured role icon still show their loader/state indicator. The one-line minimal widget uses the same family's indicators for aggregate status counts. Turning the setting off hides role icons without removing configured icons; portable loaders remain visible; RPC output keeps state indicators static. Saved settings apply immediately to newly rendered widgets and dialogs.

All six bundled agents have [role-specific icons](default-agents.md#nerd-font-icons). Add or change an icon with **[labs] Icon** in `/agents types`, or the optional `icon` frontmatter field in [your own agent](custom-agents.md#icons-labs). Retained threads keep the icon from their saved agent definition.

## Loader style (`loaderStyle`)

Choose a loader in `/agents` settings and save with **Ctrl+S**, or set `loaderStyle` in your settings file:

| Style       | Setting                  | Running frames      | Requires Nerd Font               |
| ----------- | ------------------------ | ------------------- | -------------------------------- |
| Circle      | `circle` (saved default) | Circle slices       | Yes                              |
| Braille     | `braille`                | ⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏ | No (standard Unicode, not ASCII) |
| Hourglass   | `hourglass`              | Hourglass stages    | Yes                              |
| ASCII       | `ascii`                  | `\| / - \\`         | No                               |
| ASCII Star  | `ascii-star`             | `+ x *`             | No                               |
| ASCII Pulse | `ascii-pulse`            | `= * -`             | No                               |

With **[labs] Nerd Font icons** off, the picker shows only Braille and ASCII palettes. With it on, all palettes are available. Saved Circle/Hourglass preferences render as ASCII while Nerd Fonts are off, without changing the saved preference. ASCII palettes use `+`, `=`, `!`, and `#` for completed, paused, failed, and stopped states. The compact ASCII animations are inspired by [cli-spinners](https://github.com/sindresorhus/cli-spinners/blob/main/spinners.json) (`line`, `star2`, and `toggle13`).

The loader picker shows each available family's running animation frames and completed, paused, failed, and stopped icons, so you can compare all states before choosing. Starting uses the running animation. State indicators precede the role icon when role icons are enabled; the selected family also applies to the minimal widget's counts. In non-animated output, active agents use the family's first frame.

## Cost display (`costDisplay`)

Open **Footer display** in `/agents settings` to choose the location, display value, and icon, then return and save. The stable ID/key is **`subagent_cost`**.

| Value                        | Output                                                                                                                                                                                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `off` (default) | Hide the cost display without disabling usage tracking. |
| `pi-footer-status` | Publishes `💵 $0.0000` via Pi’s `setStatus` API. In `/footer`, add **Extension Status** and pick **`subagent_cost`** from the status-key selector.                                                                                                                                                             |
| `pi-footer-event`            | Emits `pi-footer:update-widget` with `widgetId: "subagent_cost"`. Add **Pi Event Value**, enter **Widget ID** manually, and enable **Raw value only**. Event IDs do not appear in the status selector. Without an extension providing `/footer`, preserves the fallback footer, using the selected value/icon. |
| `pi-status`                  | **Replace Pi status**: sets the manager’s Pi status to `Subagents: 💵 $0.0000` or `Total: 💵 $0.0000`; no pi-footer events or custom footer.                                                                                                                                                                   |

Both status modes use the same public Pi status API: third-party footers may also display Pi status-only output. These modes never replace your footer. **Display value** (`costValue`) is independent of location: `subagents` (default) shows settled subagent-only USD; `total` adds the main session’s cost. In all modes, running subagent costs settle on completion, pause, stop, or failure. When enabled, values publish on session start/reload, immediately when a subagent starts (even at zero), after settlement/settings changes, and when main-session turns end. Switching locations clears the previous output; shutdown clears the published value.

**Icon** (`costIcon`) offers `money` (default), `coins`, or `wallet`. With **[labs] Nerd Font icons** off, these appear as 💵, 🪙, or 👛. With it on, the picker and output use corresponding Nerd Font glyphs instead. The semantic choice survives toggling font mode.

**Cost accounting.** Agent rows show estimated USD cost, including cache reads and writes, when the provider reports it. Running costs stay in those rows until the agent completes, pauses, stops, or fails; then only newly incurred costs are added to the total. Resuming, reloading, navigating branches, or reaping agents does not lose those totals, and nested agents' costs are counted once. These totals do not change Pi's native session statistics.

See [Subagent dollar totals in pi-footer](pi-footer.md) for step-by-step setup and copy-paste widget configuration, status-key, and event snippets.

## [labs] Subagent extensions (`subagentExtensions`)

Experimental per-extension chooser, **curated `"defaults"` enabled by default**. Open **[lab] Subagent extensions** in `/agents settings`. Use ↑/↓ or Tab to navigate, Space/Enter to toggle each extension, and Esc/Back to return. Then **Save and apply** (Ctrl+S) in the outer settings dialog; outer Cancel discards edits. Saved paths and the default rationale appear in row help so identically named extensions can be distinguished.

With `"defaults"`, `pi-subagent-manager` automatically loads installed packages from its tested allowlist and leaves parent-level or conflicting packages off (soft-blocked):

| Package | Default | Rationale |
| --- | --- | --- |
| `pi-background-monitor` | **On** | Subagent-aware background job monitor sharing limits and broker with `/root`. |
| `pi-context-decisions` | **On** | Filters skills and tools per prompt in subagents and routes diagnostics to `/root`. |
| `pi-context-prune` | **On** | Prunes long tool-call chains inside each subagent's own session context. |
| `pi-faster` | **On** | Applies the global `/fast` priority tier setting to subagent provider requests. |
| `pi-gauge` | **On** | Records TTFT and token throughput samples into child sessions for `/gauge graph`. |
| `pi-statistics` | **On** | Tracks subagent decision-model `classify()` calls in `pi-statistics` usage logs. |
| `pi-cache-graph` | **Off (blocked)** | Parent-level only: `/cache graph` already reads subagent transcripts directly from disk. |
| `pi-context-usage` | **Off (blocked)** | Parent-level only: interactive `/context` TUI command is unused in headless subagents. |
| `pi-gh-footer` | **Off (blocked)** | Parent footer widget only: spawns periodic `git`/`gh` polling with no footer UI in subagents. |
| `pi-checklist` | **Off (blocked)** | Parent-level checklist: loading in children creates isolated invisible checklists and shadows parent-bridged checklist tools. |

Allowlisted packages that are not installed are simply skipped. Any other discovered or local extension defaults to **Off** and can be toggled on. Soft-blocked extensions can still be manually toggled **On** in the chooser (shown as `On (override)`). `pi-subagent-manager` itself is always hard-excluded.

Per-extension changes save as `{ allow, deny }` override deltas relative to `"defaults"`, e.g. `"subagentExtensions": { "allow": ["$PI_CODING_AGENT_DIR/extensions/example.ts"], "deny": ["$PI_CODING_AGENT_DIR/npm/node_modules/pi-gauge/dist/index.js"] }` (package names such as `"pi-cache-graph"` or `"pi-gauge"` are also accepted in `allow`/`deny`, with exact paths taking precedence). Saving with empty overrides collapses back to `"defaults"`, so newly installed allowlisted packages continue to enable automatically. Inside the submenu, **Reset to defaults** restores `"defaults"`, and **Disable all** sets `false`.

The chooser saves global extensions inside Pi's resolved agent directory with the literal `$PI_CODING_AGENT_DIR/` prefix, which works with the default or a custom agent directory and does not require shell expansion. It saves project extensions inside the working directory as relative paths so the same selection works in another worktree. Files outside their respective directories keep absolute paths. Existing absolute selections still work where they match discovery; saving through the chooser converts matching paths to portable entries when possible.

The selected set is persisted in the existing Global/Current Project settings layer. Legacy `true` (all discoverable extensions), `false` (none), and `string[]` (explicit pinned path list) remain supported; opening and closing without edits preserves legacy values, while toggling an item converts to `{ allow, deny }` overrides. Saved paths or overrides that are no longer discoverable are shown as **Unavailable**, can be toggled off to clean up, and never load.

The chooser includes **auto-discovered files**, not just paths listed in `settings.json` or packages:

- `<agentDir>/extensions/*.ts` and `*.js` (normally `~/.pi/agent/extensions/foo.ts`). The existing Pi `getAgentDir()` resolution honors `PI_CODING_AGENT_DIR`; no home-directory path is hard-coded.
- Immediate subdirectories with `index.ts` or `index.js` entry points (`index.ts` takes precedence), or Pi package-manifest extension entries. This is not an unrestricted recursive scan.
- The same auto-discovery under `<cwd>/.pi/extensions`, **only for trusted projects**.

Discovery uses Pi's own resource resolver, keeping its ignore rules, directory/manifest entry-point precedence and disabled-extension patterns. Standalone files need no package manifest or explicit settings entry. This manager is always excluded, including symlinks to it.

When a subagent session opens, it reloads only selected, currently enabled extension files from user auto-discovery/configuration and, only when the main project is trusted, project auto-discovery/configuration. Pi package resource filters and disabled-extension settings are respected; missing packages are skipped, never installed. This manager is excluded to avoid starting a second subagent manager inside each child. Each factory receives a child-local runtime and its hooks run against that child's session. Reloaded extension tools take precedence over inherited main-session bridges, including tools registered on `session_start`; tool filtering still applies. Other inherited tools keep their existing bridges.

**This is filesystem/configuration discovery, not exact main-session inheritance. Bugs and unintended consequences are possible.** Read [subagent extension limitations](subagent-extension-limitations.md) before enabling it: the guide covers excluded extensions, configuration drift, `input` hook bypasses, shared side effects, non-interactive UI, and main-session tool bridges.

Save and apply affects newly opened sessions, including retained sessions reopened after reload. Already-open agents keep their extension runtime until disposed. The main agent's extensions and tool set are not changed. Leave all extensions unselected unless your extensions are safe to run across separate sessions.

## [labs] Checklist integration (`checklistIntegration`)

Experimental on/off toggle, **off by default**, for use with [pi-checklist](https://github.com/championswimmer/pi-checklist) 3.0.0 or later. The row is always shown in `/agents settings`; it is muted and cannot be turned **On** unless all of these hold right now:

- the `checklist_create`, `checklist_read` and `checklist_update` tools are loaded, active, and registered from one real `pi-checklist` package whose `package.json` version is `3.x.y` or later (prereleases, look-alikes and unreadable manifests are rejected);
- pi-checklist's task **meta** is enabled in the current session (`/checklist settings meta`; turn it off with `/checklist settings no-meta`).

Eligibility is rechecked when the menu renders, when you toggle, when you save, and before every main-agent turn. A saved **On** stays stored but is shown as inactive while requirements are unmet, and you can always turn it **Off**.

When the setting is on, eligible, and Subagent Mode is not Off, the main agent's system prompt gains a short section explaining how to tag which agent works on each checklist task with a flat meta object such as `meta: { agent: "/root/task-slug", plan: "plans/task-slug.md" }` (limits: 10 keys, keys ≤40 characters, string values ≤200 characters), and notes that tasks needing an expanded plan may set `meta.plan` to the path of one local `.txt` or `.md` plan file for the assigned agent to read if needed. In **Orchestration** mode the section also states that the main agent **must** use `checklist_create`, `checklist_read` and `checklist_update` to track its work; in **Opportunistic** mode checklist use stays optional. Subagent (worker) prompts are not changed.

pi-checklist exposes no runtime API, events or version query, so this is a source-backed adapter: identity and version come from the checklist tools' registration origin and owning `package.json`, and the current meta state mirrors pi-checklist's own rule (global `pi-checklist.json` preference, else the latest branch snapshot, else off) at session start/tree navigation, then follows meta changes made in this session. Another session editing the global preference does not change this session until it reloads or navigates. Anything unrecognized fails closed (guidance is not added). `meta.agent` and `meta.plan` are this extension's conventions, not part of pi-checklist's API. With **Enable subagent extensions**, child sessions may load their own checklist state separate from the main agent's.

## Automatic completion recaps

Completion recaps are always enabled. Legacy `finalRecap` settings are ignored.

When detached agents finish or fail and the main agent is idle, their results are sent back to the main agent. It collects results and continues any unfinished work; only when the overall task is complete does it give a final recap. The response stays in the main thread, so child notifications do not become the final visible message. Progress updates do not trigger turns, and active main-agent work is not interrupted. **Subagent Mode Off** suppresses automatic turns.

Async completion events do not wake the main agent one by one; the completion/continuation turn starts once every outstanding async agent has reported, including nested descendants. Reporting timers need not expire: completion cancels them and reevaluates batch readiness immediately. Spawn-timeout events still wake the main agent; a timeout wake and a ready completion batch are coalesced into one turn.

The scheduler retains pending notifications while the main agent is busy (including compaction), then retries once it is idle. A single turn reservation prevents duplicate wakes. Session switches and shutdown cancel scheduled delivery; completed batch IDs are persisted to avoid replaying consumed results. See the [asynchronous lifecycle flow and timing diagrams](async-lifecycle.md) for sibling completion, nested agents, timeout coalescing, and follow-up work.

**Automatic completion turns use additional tokens and context.**

## [labs] Housekeeping model (`housekeepingEnabled`, `housekeepingModel`, `housekeepingThinkingLevel`)

Experimental, **off by default**. A small model of your choice writes a **one-line summary of what each running agent is doing right now**, shown in the fullscreen tree (`/agents tree`) in place of the raw tool-call line (for example `Running the auth unit tests` instead of `Tool: bash`) and in the full status widget in place of the task.

Open **[labs] Housekeeping model** in `/agents settings` and configure it, then save with **Ctrl+S**:

| Key                         | Meaning                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| `housekeepingEnabled`       | The opt-in toggle (`false` by default).                                                        |
| `housekeepingModel`         | `provider/model-id` of the housekeeping model, or `""` for none.                               |
| `housekeepingThinkingLevel` | Reasoning effort: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, or `max`; default `low`. |

Pick the model in the dialog's searchable picker. It lists **scoped models first** (the main session's `/scoped-models`), then **every other available model** (any model with working credentials). A small, fast, inexpensive model is usually enough. Choose **Thinking level** separately. Turning **Summaries** Off keeps the chosen model and level for later; **No model** clears the model. All three keys follow the normal Global / Current Project layering, and the dots show where each is saved.

**What it does**

- After an agent's tool or text activity, the agent's task and its last few activity lines (tool names, a short single-line argument snippet such as a command or path, and assistant text) are sent to the housekeeping model, which replies with a single line of at most 80 characters.
- A nonblank summary is shown only while the agent is **starting or running**. Without one, or after completion, failure, pause or stop, the tree shows the original status (or task if empty) and the full status widget shows the task as before. The minimal count-only widget and live agent view are unchanged. The original status stays available on the thread (`agent_status` returns both `status` and `summary`).
- An explicit `agent_update` progress message or pause reason replaces the summary until fresh activity arrives.
- The selected thinking level is passed to the provider as the Pi reasoning level for every housekeeping request.
- Summaries are display-only and live-only: they are never written to the session registry, restored after a reload, or counted in cost totals.

**Never worse than off.** If the feature is disabled, no model is selected, the model is unknown, lacks credentials, or the request fails, times out or returns nothing usable, agents show exactly the status they would show without the feature. The first failure after you change settings or switch sessions produces one warning; failed calls then back off and stop for that run after three consecutive failures. Subagent Mode **Off** also turns it off.

**Throttling.** Each agent has at most one housekeeping call in flight and at most one every 10 seconds (activity during a call is coalesced into the next one, after a 1.5 s quiet period), with exponential backoff after failures. At most two calls run at once across all agents, each times out after 20 seconds, and a call is cancelled — and a late answer discarded — when the agent settles or restarts, the toggle, model or thinking level changes, or the session changes.

**Privacy and cost.** The housekeeping model sees each agent's task and recent activity text, including command and path snippets, so choose a provider you are comfortable sending that to. Calls use extra tokens at that model's price. Reported usage (including failed, cancelled, or discarded answers) is recorded in the main session as native `usage` entries, contributing to Pi's session totals and the **Total** cost display, but not the **Subagents** cost total. Extensions such as pi-stats display the actual response model as `provider/model (subagent-manager)`. These accounting entries contain no task, prompt, tool arguments, or summary text and do not enter the model's conversation context.

## Model Picking (`modelSelection`)

Which model an agent gets when its session starts.

| Option                                                  | What it does                                                             | Use when                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `pick-first-available` — **Pick First (available)**     | First entry in the type's `models` with configured credentials.          | You trust your per-agent lists and want them honored regardless of `/scoped-models`.       |
| `pick-first-scoped` — **Pick First (scoped)** (default) | Same, but the model must also be in the main session's `/scoped-models`. | You use `/scoped-models` as an allowlist (cost, compliance) and want agents to respect it. |
| `use-current` — **Use Current**                         | Ignores `models`; uses the main session's current model.                 | One model for everything, or quick testing.                                                |

- Types with no `models` inherit the parent's model in both Pick First modes.
- Your list's order decides, not the scoped list's order.
- No match → spawn fails clearly. An empty `/scoped-models` means unrestricted: all available models are eligible.
- `use-current` uses the **main** session's model, even for nested or reopened agents. It refuses to start or resume a thread with an explicit `agent_spawn` model choice instead of silently switching it. Thinking levels stay per-agent.
- In either Pick First mode, an [explicit `agent_spawn` choice](tools-and-ui.md#model-facing-tools) pins one configured model with no failover, including when the thread resumes.
- `modelSuggestions` never affects this.
- Switching modes doesn't change the model of already-open sessions. An explicit choice cannot run another turn under **Use Current**.
- Legacy `scopedModelFiltering: true` → `pick-first-scoped`; `false` → `pick-first-available`.

### Labs: Model Failure Fallthrough

**[Lab] Model Failure Fallthrough** (`modelFailureFallthrough`) is off by default. Turn it on to try alternate models after authentication or qualifying rate-limit or quota failures, and keep using the replacement until Pi reloads.

The ordered `models` list is the ladder, keyed by exact agent type plus exact list order. A floor is shared in memory by all spawns, steers, forks, restores, and branches of that type. Eligibility is rechecked at every attempt and on future routing:

- **Pick First (available)** continues to the next available, credential-authorized model without imposing `/scoped-models` filtering.
- **Pick First (scoped)** continues only to the next model that is also in the current scope (or any available model when scope is unrestricted).

The floor is monotonic: a failure can move it down the ladder, never wrap or move upward. Concurrent stale failures cannot jump past a newer floor. Scope or credential drift may make the next eligible rung farther down the list, but never broadens a scoped policy. Explicit pins, **Use Current**, inherited types with no `models` list, and the main session do not gain a fallback ladder.

Qualification is deliberately conservative and uses structured provider attribution. It includes confirmed 401 authentication failures, typed 403 access/model entitlement, durable quota/spend limits, and provider-specific structured payment/model-unavailable cases. Known transient or ambiguous 429s, 5xx/overload/timeouts, request-shape/context/tool errors, moderation, safety, and policy failures do not qualify. Unverified Copilot, Kimi, and xAI subscription wire codes are not guessed. Where supported, Codex `usage_limit_reached`/`spend_limit_reached` stream errors are recognized; an ambiguous Codex 429 alone is not.

No failed prompt, partial output, cancelled request, tool result, or queued turn is replayed after generation has started. In that case a qualifying failure advances only **future** routing. Compaction and summary requests never acquire ladder replay, and provider-specific credentials/options from the failed provider are not forwarded to a different provider. Exhaustion leaves the final floor in place and produces the original failure rather than wrapping. This opt-in path does not read or write the legacy persisted branch marker; old markers cannot seed it, and enabling the setting cannot preserve a floor from history.

State lasts until a real Pi `/reload` or process restart. Pi reuses it through `/tree`, `/agents` reload, and persisted `/new`, `/resume`, and `/fork` runtime replacements when their old and new session-file identities can be matched. In-memory session replacements do not expose a sound isolated file pair, so the state transfer is intentionally not guessed for them.

**Provider failover with Lab Off.** Existing behavior is unchanged. In either Pick First mode, a recognized 4xx/5xx client/provider error before `start` uses the next eligible entry. That legacy path recognizes a broader set of provider/rate/overload errors and keeps a monotonic floor only on the retained transcript branch, persisted in a custom branch marker. It does not share that floor with siblings or branches. Restoring after changing/removing the marked model fails clearly. Use Current and types without `models` have no failover list.

## Tool Filtering (`toolFiltering`)

How the type's `tools.allow` / `tools.block` lists are applied.

| Option                                                  | What it does                                                         | Use when                                   |
| ------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------ |
| `allowed` — **Allowed (except blocked)**                | Only `allow` tools, minus `block`. Empty/missing `allow` = no tools. | Least privilege. Recommended.              |
| `all-except-blocked` — **All except blocked** (default) | Ignores `allow`; everything except `block`.                          | Your definitions only list what to forbid. |
| `all` — **All**                                         | Ignores both lists.                                                  | Trusted local experiments.                 |

- "All" includes child-local built-in and manager tools plus the main session's registered non-hidden tools. Exact-name allow/block lists apply to this inventory.
- Inherited tools retain exposure and active status. Deferred/codemode tools are discoverable through child-local codemode when permitted; direct tools remain model-facing when active.
- By default, built-in tools, manager controls, codemode and tool search remain child-local. External calls reuse main-session resources/context rather than loading fresh extensions or MCP connections. With [Enable subagent extensions](#labs-enable-subagent-extensions-subagentextensions), reloaded extension tools execute in the child instead. Bridged callable tools remain subject to the main session's tool policy; session-mutating external tools are not necessarily isolated to the child. Skills and project context files are not automatically loaded.
- Other custom **model-only** tools fail closed: the SDK cannot bridge them while preserving root permission/result hooks. Run those in the main session.
- UI/command-driven resumes after reopening the main session need a main-session `agent_*` tool call to establish the execution bridge; use `agent_steer` rather than the thread dialog.
- Applies to newly started sessions (including retained ones reopened after reload). Already-open sessions keep their selected tools, and the main session's tool set is unchanged.
- All except blocked and All can expose `agent_spawn` to types that weren't meant to delegate.

## Max Levels (`maxLevels`)

Maximum tree depth, counting the main conversation as level 1. Integer 1–32. Default `3` = children and grandchildren.

| Value         | Effect                   | Use when                                             |
| ------------- | ------------------------ | ---------------------------------------------------- |
| `1`           | No new subagents         | Block spawning while still resuming existing threads |
| `2`           | Children only            | Flat fan-out; simplest to follow                     |
| `3` (default) | Children + grandchildren | An `architect` coordinating workers                  |
| `4+`          | Deeper trees             | Large hierarchical teams                             |

Independent roots like `/k` count as level 2, so they can't bypass the limit. Lowering it still lets you resume existing deeper threads.

## Max Concurrent (`maxConcurrent`)

Threads starting or running at once, across the whole tree. Parents waiting on children count. Default `16`.

Lower it for rate limits or cost. Raise it for wide fan-out. When full, spawns **fail** — they don't queue.

## Max Threads (`maxThreads`)

Total retained threads (any state) per main session. Default `64`.

Lower it to keep the tree tidy. Raise it for long sessions with many agents. When full, [Thread limit policy](#thread-limit-policy-threadlimitpolicy) frees a slot; spawns fail only when nothing can be evicted.

## Thread Limit Policy (`threadLimitPolicy`)

What happens when a new agent would exceed [Max Threads](#max-threads-maxthreads). Shown as **Thread limit policy** next to **Retained threads** in `/agents`.

| Option           | What it does                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| `reap` (default) | Reaps the oldest completed agents, only as many as needed for the new agent, then spawns.                   |
| `rotate`         | Like `reap`; when no completed agent can be reaped, evicts the oldest paused or stopped agent, then spawns. |

- Running (starting or running) agents are never evicted.
- Eviction follows `/agents reap` protection: settled children of active parents, ancestors of retained agents and ancestors of the new agent are kept.
- Each eviction shows one info notice naming the evicted agents, e.g. `Thread limit reached (8/8): rotating out oldest agent /root/worker-3`. No notice appears when no slot had to be freed.
- When nothing can be evicted (for `reap`: no completed agent can be reaped), the spawn fails with `Total thread limit reached`.
- Evicted agents are forgotten like reaped ones: they cannot be resumed with `agent_steer`. Their session files are not deleted.

## Scope

Settings are read in order: **built-in defaults → Global → trusted Current Project**.
All keys are optional. The dialog saves only values different from the lower layer,
so unchanged settings continue inheriting future global changes.

**Restore defaults** asks you to pick **Global** or **Project** (Project only in a
trusted project). The picker shows the exact `settings.json` path each choice
deletes. Choosing one deletes that file immediately — nothing is rewritten with
default or empty values — then reloads settings and discards unsaved edits. A
missing file is not an error. There is no undo, and Cancel in the outer dialog
cannot bring the file back. Deleting the Project file returns the save scope to
Global; Global values still apply beneath any remaining Project file.

Colored dots before each setting describe saved changes: an **accent dot** means
changed in Global relative to defaults; a **warning dot** means changed in Current
Project relative to effective global settings. Both dots appear when both layers
change that setting, even when the project restores the built-in default. Equal
values are not changes. Unsaved edits do not change the dots. Footer display groups
the provenance of its three settings; its submenu shows each separately.

The save scope is **Global** when no project settings file exists and **Current
Project** when one exists. It is determined independently for each project; the old
cross-project `ui-state.json` preference is no longer used by this dialog.
Untrusted projects always read and save Global only.

Changing scope opens a confirmation screen with **Cancel selected by default**:

- **Global → Current Project:** Confirm creates the project settings file as an
  empty object (inheriting global). Unsaved edits are kept; Save and apply writes
  them to Project. Future edits in this project use Project scope.
- **Current Project → Global:** Confirm deletes only this manager's project
  settings file, discards unsaved edits, reloads global/default values immediately,
  and routes future saves to Global. Project values are not copied into Global.
- **Cancel / Esc:** no files, values, or scope are changed.

Confirmed scope changes happen **immediately** and survive cancelling the outer
settings screen. Ordinary value edits still require **Save and apply**. Running
agents and retained threads are kept.

The dialog warns about invalid settings layers. Project saves are blocked until an
invalid Global layer is fixed, rather than persisting a default-based snapshot.
If settings layers change while the dialog is open, Save and scope transitions
refuse the stale draft: reopen settings to load the new values before editing.

### Diagnostics from selected child extensions

Selected extensions can emit `pi-subagent-manager:diagnostic` on their child-local
`pi.events` bus to send bounded info/warning/error reports to the parent UI and
agent context, without writing stderr. Use the live
`pi-subagent-manager:diagnostic:probe` handshake before selecting that reporting
path. This is available only when selected extensions actually load; it does not
intercept `console.error` or add tools. See [the protocol, limits and example](subagent-extension-limitations.md#child-extension-diagnostics).
