# Spec Interrogator

**Paste a user story or a public GitHub issue. Eight AI agents interrogate it, verify their own work with deterministic code tools, and hand back the questions to ask the client, a validated Gherkin test suite, a test plan ranked by risk, Playwright stubs, and a Jira CSV — before the sprint starts.**

Built by Syed Muhammad Ahmad (QA) for the SSI Agent-A-Thon 2026.

- **Live deployment:** https://spec-interrogator.vercel.app
- **Source:** https://github.com/syedmuhdahmad/spec-interrogator
- **Roadmap:** [docs/ROADMAP.md](docs/ROADMAP.md)

![Spec Interrogator landing page](docs/screenshot-hero.png)

---

## Table of Contents

- [Why Spec Interrogator](#why-spec-interrogator)
- [Outputs & User Interface](#outputs--user-interface)
  - [Exported Artifacts](#exported-artifacts)
  - [UI Tabs & Live Monitoring](#ui-tabs--live-monitoring)
  - [Built-In Sample Cases](#built-in-sample-cases)
- [Architecture & Multi-Agent Pipeline](#architecture--multi-agent-pipeline)
  - [Pipeline Flow](#pipeline-flow)
  - [Step-by-Step Reference](#step-by-step-reference)
  - [Deterministic Code Tools](#deterministic-code-tools)
  - [Feedback Loops & Self-Verification](#feedback-loops--self-verification)
  - [Graceful Degradation](#graceful-degradation)
- [API & Streaming Protocol](#api--streaming-protocol)
  - [`GET /api/status`](#get-apistatus)
  - [`POST /api/run`](#post-apirun)
  - [NDJSON Event Reference](#ndjson-event-reference)
- [Guardrails, Caps & Security](#guardrails-caps--security)
  - [Pipeline Caps (`LIMITS`)](#pipeline-caps-limits)
  - [Rate Limits & Concurrency (`RATE_LIMITS`)](#rate-limits--concurrency-rate_limits)
  - [Threat Mitigations & HTTP Headers](#threat-mitigations--http-headers)
- [Measured Live Performance](#measured-live-performance)
- [Local Setup & Development](#local-setup--development)
  - [Prerequisites & Tech Stack](#prerequisites--tech-stack)
  - [Quick Start](#quick-start)
  - [Mock Mode (Zero Token Spend)](#mock-mode-zero-token-spend)
  - [Replay Mode & Recording Replays](#replay-mode--recording-replays)
  - [Environment Variables](#environment-variables)
- [Testing, Verification & CI](#testing-verification--ci)
- [Deployment](#deployment)
- [Project Layout & Design Principles](#project-layout--design-principles)
  - [Extending the Pipeline](#extending-the-pipeline)
- [Honest Limits & Known Trade-Offs](#honest-limits--known-trade-offs)
- [Hackathon Compliance](#hackathon-compliance)

---

## Why Spec Interrogator

Ambiguous requirements are the cheapest defects to fix and the most expensive to miss. A phrase like *"top-ups should be fast and secure"* costs one message to the client at sprint grooming, and a change request if discovered in UAT.

Spec Interrogator automates the first-pass analysis a senior QA engineer performs on a new story — typically in 45 to 90 seconds — while keeping every step, tool call, and correction loop visible on screen.

**Intended users:** QA engineers, business analysts, and project managers during backlog refinement and sprint grooming.

---

## Outputs & User Interface

### Exported Artifacts

Every completed run builds four downloadable files via the deterministic Reporter step (`lib/tools/exporters.ts`). File names are derived from a slugified version of the story or feature title (capped at 48 characters with trailing hyphens trimmed).

| File | MIME Type | Contents |
| --- | --- | --- |
| `<slug>-test-plan.md` | `text/markdown` | Full Markdown test plan: domain, overall risk level, summary, numbered client questions (with quotes and impact), acceptance criteria table (flagging any unverified quote), edge cases table, past-bug lessons (for GitHub issues), scenarios ordered by priority (`P1`–`P3`), coverage summary (including any medium/low edge cases without a scenario), known validation gaps, and Skeptic reviewer notes. |
| `<slug>.feature` | `text/plain` | Official-parser-validated Gherkin feature file with `@AC-n`, `@EC-n`, code-assigned `@needs-clarification`, and final `@P1`–`@P3` priority tags. |
| `<slug>.spec.ts` | `text/plain` | Playwright test file containing one `test.fixme(...)` per scenario, preserving tags (`@AC-n`, `@EC-n`, `@needs-clarification`, `@P1`–`@P3`), `Background` steps, scenario steps, and `Examples` tables as sanitized `//` comments. |
| `<slug>-jira.csv` | `text/csv` | RFC-4180 CSV (`\r\n` line endings) with columns `Summary`, `Issue Type`, `Priority`, `Labels`, and `Description`. Emits `Task` rows (`needs-clarification`) for every client question and `Test` rows (`test-case`, criterion/edge-case labels, plus `needs-clarification` when applicable) for every ranked scenario, including `Background` and `Examples` tables. All cells are protected against CSV formula injection. |

### UI Tabs & Live Monitoring

As events stream over NDJSON, the browser (`components/Workbench.tsx`, `components/Timeline.tsx`, `components/Results.tsx`) updates in real time:

- **Live summary strip:** Questions found, scenarios generated, acceptance criteria covered, feedback loops triggered, total tokens, elapsed clock, and estimated cost on completion.
- **11-step agent roster:** Shows the live status (`Waiting`, `Working`, `Done`, `Failed`, `Skipped`) of every pipeline step at a glance.
- **Agent timeline:** Chronological stream of each agent round, model name, duration, token count, nested deterministic tool calls (`✓`/`✗`), retry notices, and `↺ Loop` banners showing why work was sent back.
- **Six result tabs** (keyboard navigable with Left/Right arrows):
  1. **Questions** — Severity-sorted ambiguities with verbatim requirement quotes, verification warnings, impact, and a one-click **Copy as message** button.
  2. **Criteria** — Domain/risk summary, `AC-1..n` acceptance criteria with source quotes, and `EC-1..n` edge cases table.
  3. **Feature** — Line-numbered, syntax-tinted Gherkin with pass/fail coverage chips, inline problem list (if any), and copy button.
  4. **Test plan** — Scenarios in execution order (`P1` -> `P2` -> `P3`) with reasons, Skeptic review notes (badged `Addressed in the revision` when revised cleanly), and clickable GitHub history lessons.
  5. **Exports** — Preview and download any of the four generated files.
  6. **Log** — Plain-text timestamped trace of every non-heartbeat event in the run.

### Built-In Sample Cases

Four one-click cases are bundled in `lib/samples.ts` (three invented stories with deliberate ambiguities plus one public GitHub issue; no client or company data is used):

| Label | ID | Input Type | Focus |
| --- | --- | --- | --- |
| `CASE 01` | `wallet-topup` | Text | Fintech debit-card wallet top-up ("fast and secure", "large amounts", no concrete thresholds). |
| `CASE 02` | `clinic-booking` | Text | Healthcare appointment booking, rescheduling ("reasonable time"), and cancellation. |
| `CASE 03` | `password-reset` | Text | Security email password reset ("some time", "strong", "recent password"). |
| `BONUS` | `github-issue` | GitHub URL | Public issue `microsoft/playwright#30976`; exercises `fetch_github_issue` and `search_github_issues`. |

---

## Architecture & Multi-Agent Pipeline

### Pipeline Flow

```mermaid
flowchart TD
    IN[1. Intake<br/>code: paste or fetch_github_issue] --> PL[2. Planner<br/>main model]
    PL --> AN[3. Analyst<br/>fast model · acceptance criteria]
    AN --> AH[4. Ambiguity Hunter<br/>main model]
    AN --> EC[5. Edge-Case Explorer<br/>fast model]
    AN --> HS[6. History Scout<br/>fast model + search_github_issues]
    AH --> TD[7. Test Designer<br/>main model · writes Gherkin]
    EC --> TD
    HS --> TD
    TD --> VA{8. Validator<br/>code: markClarifications +<br/>parse_gherkin + check_coverage}
    VA -- "fails: extend or fix (max 2)" --> TD
    VA -- valid and covered --> SK{9. Skeptic<br/>main model}
    SK -- "major problem: revise (max 1)" --> TD
    SK -- pass --> RR[10. Risk Ranker<br/>fast model]
    RR --> RE[11. Reporter<br/>code: applyPriorityTags + export_artifacts]
```

![A finished run: stats, agent roster, timeline and client questions](docs/screenshot-run.png)

*A finished live run of the public GitHub issue sample: the issue was fetched, the History Scout searched the repository's closed bugs, and both feedback loops fired.*

### Step-by-Step Reference

Eight steps call an LLM (through a single metered wrapper in `lib/agents/base.ts`) and three steps are deterministic TypeScript. Steps 4, 5, and 6 execute in parallel via `Promise.allSettled`.

| # | Step (`id`) | Kind | Model Tier | `maxTokens` | Required? | Job & Code Post-Checks |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Intake** (`intake`) | Code | — | — | Yes | Validates pasted text (`40`–`8,000` chars) or fetches a public GitHub issue + up to 5 comments via `fetch_github_issue` and truncates to `8,000` chars if needed. |
| 2 | **Planner** (`planner`) | Agent (JSON) | `main` | `900` | No | Identifies domain, summary, 3–5 risk focus areas, and overall risk level (`high`/`medium`/`low`). Falls back to a neutral brief on failure. |
| 3 | **Analyst** (`analyst`) | Agent (JSON) | `fast` | `1,800` | Yes | Extracts 3–8 testable acceptance criteria without inventing rules. **Code assigns `AC-1..n` IDs** and checks every `sourceQuote` against the raw text (`quoteVerified`). |
| 4 | **Ambiguity Hunter** (`ambiguity`) | Agent (JSON) | `main` | `3,000` | No | Finds up to 8 vague, contradictory, or missing requirements and writes single-decision client questions. **Code verifies non-empty quotes** against the raw text and sorts by severity (`high` -> `medium` -> `low`). |
| 5 | **Edge-Case Explorer** (`edgecases`) | Agent (JSON) | `fast` | `2,600` | No | Proposes 4–8 requirement-specific edge cases across boundary, validation, error, permissions, concurrency, state, and locale. **Code assigns `EC-1..n` IDs** and drops any invented `relatedAC` IDs. |
| 6 | **History Scout** (`history`) | Agent + Tool (2-turn JSON) | `fast` | `1,400` | No (GitHub only) | Turn 1 chooses 1–2 plain keyword queries. Code sanitizes queries and calls `search_github_issues` on closed issues in the same repo (excluding the issue itself). Turn 2 distills up to 4 lessons. **Code strips any cited issue numbers not present in actual search results** and drops unsupported lessons. |
| 7 | **Test Designer** (`designer`) | Agent (Fenced Gherkin) | `main` | `6,000` | Yes (initial draft) | Writes a Gherkin `.feature` file (6–10 scenarios, under 110 lines, using `<TBD: ...>` placeholders for undecided questions rather than guessing). Rejects truncated replies (`finish_reason === "length"`). Handles four task modes: `initial`, `extend`, `fix`, and `revise`. |
| 8 | **Validator** (`validator`) | Code | — | — | Yes | Normalizes `@needs-clarification` via `markClarifications`, parses with `@cucumber/gherkin`, and checks coverage & scenario structure via `checkCoverage`. Emits exact failures back to the Test Designer. |
| 9 | **Skeptic** (`skeptic`) | Agent (JSON) | `main` | `2,200` | No | Reviews only a suite that passed the Validator. Looks for weak `Then` assertions, missing negative paths, mistagged criteria, duplicates, and invented rules (while respecting `<TBD: ...>` placeholders for open questions). **Code derives `verdict`** strictly from whether any `major` issue exists. |
| 10 | **Risk Ranker** (`ranker`) | Agent (JSON) | `fast` | `2,200` | No | Assigns `P1`, `P2`, or `P3` with a concise reason to every parsed scenario ID (`S1..Sn`), raising priority for areas with past bugs or open questions. **Code merges and defaults any missing scenario to `P2`**, sorting `P1` -> `P2` -> `P3`. |
| 11 | **Reporter** (`reporter`) | Code | — | — | Yes | Injects `@P1`–`@P3` tags into the `.feature` file (`applyPriorityTags`, verified by re-parsing) and generates the 4 export files (`buildExports`). |

### Deterministic Code Tools

All code tools live in `lib/tools/` with zero LLM imports:

1. **`lib/tools/github.ts`** (`fetch_github_issue`, `search_github_issues`) — Strict URL parsing (`https://github.com/<owner>/<repo>/issues/<number>`), pull-request rejection, HTML comment/image stripping, search-qualifier stripping (`repo:`, `user:`, etc.), and 8-second request timeouts with `redirect: "error"`.
2. **`lib/tools/gherkin.ts`** (`parse_gherkin`, `applyPriorityTags`) — Uses the official `@cucumber/gherkin` parser (`AstBuilder`, `GherkinClassicTokenMatcher`, `Parser`). Assigns deterministic `S1..Sn` scenario IDs, keeps `Background` steps separate from each scenario's own `steps` (supporting both Feature-level and `Rule`-level backgrounds), extracts `Examples` tables, deliberately does **not** inherit Feature-level tags for coverage claims, and safely injects `@P1`–`@P3` tags bottom-up before re-parsing to guarantee syntax safety.
3. **`lib/tools/coverage.ts`** (`check_coverage`, `describeValidation`) — Verifies that:
   - The file parses cleanly and contains at least one scenario.
   - Every scenario has a unique name, steps, at least one `When` (`Action`) step, and at least one `Then` (`Outcome`) step.
   - Every `Scenario Outline` has at least one `Examples` data row.
   - Every scenario is linked via `@AC-n`, `@EC-n`, or code-assigned `@needs-clarification`.
   - Every acceptance criterion (`AC-1..n`) and every `high`-severity edge case (`EC-n`) is covered by at least one scenario.
   - No scenario references an unknown `@AC-n` or `@EC-n` ID.
4. **`lib/tools/clarification.ts`** (`markClarifications`) — Enforces that `@needs-clarification` is computed by code, never trusted to the LLM. Strips all model-written `@needs-clarification` tags (ignoring doc strings and preserving comments/line endings) before parsing, detects every scenario block containing `<TBD`, and inserts `@needs-clarification` cleanly on that scenario's tag line, re-parsing to ensure validity.
5. **`lib/tools/exporters.ts`** (`export_artifacts`) — Builds the Markdown test plan, `.feature` file, Playwright `.spec.ts` stubs, and Jira `.csv` import file with CSV formula neutralisation (`csvCell`) and JavaScript comment line-break sanitization (`commentSafe`, covering control chars plus U+2028/U+2029).

### Feedback Loops & Self-Verification

Every LLM call goes through `lib/agents/base.ts`, which validates replies against Zod schemas (`lib/core/schemas.ts`) or fenced Gherkin checks and allows at most `LIMITS.maxOutputRetries` (`1`) self-correction retry per step if a reply is malformed or truncated.

Above the individual-agent level, the orchestrator (`lib/orchestrator.ts`) runs two bounded inter-agent loops:

1. **Validator -> Test Designer (max `2` fix rounds):**
   - If the Gherkin parses cleanly and has no scenario structural defects, and only acceptance criteria or high-severity edge cases are uncovered, the Test Designer runs in **`extend`** mode: it writes *only* the missing scenarios and `appendScenarios()` stitches them into the existing file. This saves tokens and cannot regress existing coverage.
   - If there are parse errors or structural defects, the Test Designer runs in **`fix`** mode and rewrites the complete file with the exact list of defects.
2. **Skeptic -> Test Designer (max `1` revision round):**
   - Runs **only** when the draft passed the Validator (reviewing broken syntax wastes tokens).
   - If the Skeptic finds at least one `major` issue, the Test Designer revises the suite (`revise` mode), which is then re-validated (sharing the remaining `maxFixRounds` budget if needed).
   - **No regression guarantee:** If the revised suite fails automated checks, it is discarded and the earlier valid suite is kept.

### Graceful Degradation

Only **Intake**, **Analyst**, and the **Test Designer's initial draft** are fatal if they fail. Every other step (Planner, Ambiguity Hunter, Edge-Case Explorer, History Scout, fix rounds, Skeptic, revision, Risk Ranker) is optional:

- On failure, the orchestrator logs the reason, appends a user-facing note, substitutes a safe fallback (e.g., `fallbackPlan`, `fallbackRanking`, or the prior valid draft), and continues to the Reporter so the visitor never loses work already produced.
- Before starting any optional step, `hasTimeFor()` checks whether remaining time before `runDeadlineMs` (`250 s`) exceeds `optionalStepReserveMs` (`70 s`); if not, the step is skipped cleanly so the Reporter still finishes before the `285 s` hard stop.
- Individual model calls also receive a dynamic `callTimeoutMs` that leaves `finishReserveMs` (`8 s`) before the hard stop.

---

## API & Streaming Protocol

### `GET /api/status`

Returns the server's current operating mode without exposing any environment variable values (`Cache-Control: no-store`).

```json
{
  "mode": "live",
  "maxInputChars": 8000
}
```

Possible `mode` values:
- `"live"` — Real LiteLLM calls enabled.
- `"mock"` — `MOCK_LLM=1` local stand-in model active.
- `"replay"` — `DEMO_MODE=replay`; live runs disabled, recorded replays served from `/replays/<sampleId>.json`.
- `"offline"` — Server is missing `LITELLM_BASE_URL` / `LITELLM_API_KEY` or has a configuration error.

### `POST /api/run`

Starts an interrogation and streams `application/x-ndjson; charset=utf-8` (one JSON `RunEvent` per line, plus a `ping` heartbeat every 10 seconds to keep proxies open).

**Request body (pasted story):**
```json
{
  "kind": "text",
  "text": "As a customer, I want to top up my wallet...",
  "title": "Optional title"
}
```

**Request body (public GitHub issue):**
```json
{
  "kind": "github",
  "url": "https://github.com/microsoft/playwright/issues/30976"
}
```

**Pre-flight validation & HTTP status codes** (all evaluated before any LLM call):

| Status | Meaning |
| --- | --- |
| `200` | Stream started (`application/x-ndjson; charset=utf-8`, `Cache-Control: no-store, no-transform`, `X-Accel-Buffering: no`). |
| `400` | Invalid JSON, missing fields, story shorter than 40 characters, or invalid GitHub issue URL. |
| `403` | Request did not come from the app's own `Origin` (or `Sec-Fetch-Site: same-origin`). |
| `413` | Request body exceeded 32 KB or story exceeded 8,000 characters. |
| `415` | `Content-Type` is not `application/json`. |
| `429` | Concurrency gate full, per-IP window exceeded, or instance hourly limit reached (includes `Retry-After` header). |
| `503` | Server is in `replay` mode or not configured with LiteLLM credentials. |

### NDJSON Event Reference

Every streamed object carries `t` (milliseconds elapsed since `run_start`) plus a discriminated `type`:

| `type` | Payload Fields | Purpose |
| --- | --- | --- |
| `run_start` | `runId`, `mode`, `source`, `title` | Marks run start and active mode (`live` \| `mock` \| `recorded`). |
| `agent` | `agent`, `status` (`start`\|`done`\|`error`\|`skipped`), `message?`, `ms?`, `model?`, `tokensIn?`, `tokensOut?`, `round?` | Updates the roster and timeline for one pipeline step. |
| `tool` | `agent`, `tool`, `ok`, `message`, `ms?` | Records a deterministic code tool call (`fetch_github_issue`, `search_github_issues`, `parse_gherkin`, `check_coverage`, `export_artifacts`). |
| `loop` | `from`, `to`, `round`, `max`, `reason` | Announces a Validator or Skeptic feedback loop back to the Test Designer. |
| `artifact` | `key`, `data` | Delivers structured data as soon as it is ready (`story`, `plan`, `criteria`, `ambiguities`, `edgeCases`, `history`, `feature`, `validation`, `review`, `ranking`, `exports`). |
| `ping` | *(none)* | Keep-alive heartbeat every 10 seconds (ignored in UI event log). |
| `run_done` | `ms`, `llmCalls`, `tokensIn`, `tokensOut`, `estCostUsd`, `partial`, `note?` | Final totals and whether any optional step degraded (`partial: true`). |
| `run_error` | `message` | Safe `UserFacingError` message when a run aborts or fails. |

---

## Guardrails, Caps & Security

### Pipeline Caps (`LIMITS`)

All loop, input, token, and time caps are defined in one server-only file (`lib/config.ts`) and enforced by `runPipeline` and `UsageMeter`:

| Constant | Value | Purpose |
| --- | --- | --- |
| `minInputChars` | `40` | Minimum story length worth analysing. |
| `maxInputChars` | `8,000` | Maximum story length accepted or retained from GitHub. |
| `maxFixRounds` | `2` | Maximum Validator -> Test Designer fix/extend loops per run. |
| `maxReviseRounds` | `1` | Maximum Skeptic -> Test Designer revision loops per run. |
| `maxHistorySearches` | `2` | Maximum GitHub closed-issue searches by the History Scout. |
| `maxOutputRetries` | `1` | Maximum self-correction retries per agent call on unusable or truncated output. |
| `maxRunTokens` | `90,000` | Hard token ceiling (input + output) checked before every model call. |
| `runDeadlineMs` | `250,000` (250 s) | Soft deadline used to decide whether optional steps can start. |
| `optionalStepReserveMs` | `70,000` (70 s) | Minimum time remaining before `runDeadlineMs` required to start an optional step. |
| `finishReserveMs` | `8,000` (8 s) | Buffer held back from individual call timeouts so the Reporter can finish. |
| `runHardStopMs` | `285,000` (285 s) | Hard `AbortController` cutoff (inside Vercel's 300 s `maxDuration`). |

### Rate Limits & Concurrency (`RATE_LIMITS`)

| Constant | Value | Purpose |
| --- | --- | --- |
| `MAX_BODY_BYTES` | `32,000` bytes | Streaming request-body byte limit in `lib/security.ts`. |
| `perIpRuns` / `perIpWindowMs` | `6` runs / `10 min` | Sliding-window limit per client IP (intentionally loose so judges on a shared office network are not blocked). |
| `globalRuns` / `globalWindowMs` | `20` runs / `60 min` | Sliding-window limit per server instance across all visitors. |
| `maxConcurrentRuns` | `4` | Active runs allowed simultaneously per instance (respects the gateway's 60 req/min limit). |

The concurrency slot is acquired before per-IP/global allowances are debited, so being turned away as busy does not consume a visitor's quota.

### Threat Mitigations & HTTP Headers

| Risk | Mitigation |
| --- | --- |
| **API key exposure** | Read only on the server from `process.env` in `lib/config.ts`. Never prefixed with `NEXT_PUBLIC_`. `npm run check:secrets` (`scripts/check-secrets.mjs`) and GitHub Actions CI scan every tracked file on every push for API key prefixes, GitHub tokens, Bearer tokens, private keys, assigned env keys, and tracked `.env*` files. |
| **Prompt injection** | All user text, GitHub issues, and GitHub search results are wrapped via `untrusted(tag, text)` in `lib/agents/base.ts`, which defuses matching closing tags inside the payload and instructs every agent to treat the block strictly as data. No agent has a write/mutating tool. |
| **SSRF via GitHub URLs** | `lib/tools/github.ts` only ever contacts `https://api.github.com` with regex-validated owner/repo/number, `redirect: "error"`, and an 8-second timeout. Search terms are sanitized to strip GitHub search qualifiers so queries stay scoped to the target repo. |
| **Cross-site abuse** | `isSameOrigin()` requires a matching `Origin` header (or `Sec-Fetch-Site: same-origin`) on `POST /api/run`. |
| **XSS & output injection** | Model output is rendered solely as React text (no `dangerouslySetInnerHTML`). CSV cells neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r` formula characters. Playwright comment lines strip control characters and JS line separators (`U+2028`, `U+2029`). |
| **Client-side cancellation** | Pressing **Stop** or closing the tab aborts the request; `vercel.json` sets `supportsCancellation: true` on `app/api/run/route.ts` and the `ReadableStream` `cancel()` callback aborts the pipeline's `AbortController`. |
| **Error leakage** | Only `UserFacingError` messages reach the browser; all unexpected errors are logged server-side and replaced with a generic message. |
| **Third-party requests** | All fonts (`@fontsource/press-start-2p`, `@fontsource/silkscreen`, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`) are bundled locally so the browser makes zero external requests. |

`next.config.ts` applies the following HTTP security headers to all routes (with `poweredByHeader: false`):
- `Content-Security-Policy`: `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `connect-src 'self'`, `font-src 'self'`, `img-src 'self' data:`, `upgrade-insecure-requests` (production). `'unsafe-inline'` is permitted for scripts/styles as required by Next.js without per-request nonces.
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `Strict-Transport-Security: max-age=63072000; includeSubDomains`
- `Cross-Origin-Opener-Policy: same-origin`

---

## Measured Live Performance

Measured on the live Vercel deployment using the configured gateway models (`claude-sonnet-5-5` main, `claude-haiku` fast). Costs are on-screen estimates using the default assumed token prices (`$3/$15` per 1M main, `$1/$5` per 1M fast), not invoice billing data.

| Sample Run | Model Calls | Total Tokens | Duration | Loops Fired | Estimated Cost | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| **CASE 01** (Wallet top-up — clean first draft) | 7 | ~16,190 | 43–44 s | 0 | $0.105–$0.111 | 6/6–7/7 criteria, 7/7–8/8 edge cases, 9 scenarios, Skeptic passed |
| **CASE 02** (Clinic appointments — both loops) | 9 | 36,074 | 92 s | 2 | ~$0.26 | 8/8 criteria, 6/7 edge cases, 10 scenarios, Skeptic issues revised |
| **CASE 03** (Password reset — 1 fix loop) | 8 | 23,930 | 61 s | 1 | $0.161 | 6/6 criteria, 7/7 edge cases, 10 scenarios, Skeptic passed with minor notes |
| **BONUS** (GitHub issue `microsoft/playwright#30976`) | 11 | 39,330 | 83 s | 2 | $0.235 | 5/5 criteria, 9 scenarios, 2 lessons from 8 closed issues |

---

## Local Setup & Development

### Prerequisites & Tech Stack

- **Node.js:** `>= 20.19` (CI runs Node 22)
- **Framework:** Next.js `16.4.6` (App Router, Cache Components, Partial Prefetching, Turbopack), React `19.3`, TypeScript `5`
- **Styling & Fonts:** Tailwind CSS `4.3` (`@tailwindcss/turbopack`), bundled `@fontsource/*` pixel/sans/mono fonts
- **Validation & Parsing:** Zod `4.6`, `@cucumber/gherkin` `43`, `@cucumber/messages` `35`
- **LLM Client:** `openai` SDK `7.65` (isolated strictly inside `lib/llm/litellm.ts`)
- **Testing:** Vitest `5.1`

### Quick Start

```bash
npm install
cp .env.example .env.local     # fill in LITELLM_BASE_URL and LITELLM_API_KEY
npm run dev                    # opens http://localhost:3000
```

> **Windows / PowerShell notes:**
> - Set a single-command environment variable with `$env:MOCK_LLM=1; npm run dev`.
> - When calling `/api/run` from a terminal script, use `curl.exe` (not PowerShell's `curl` alias) and include `-H "Origin: http://localhost:3000"` so the same-origin check accepts it.
> - After running `npm run build`, restart `npm run start` so the server serves the new static asset hashes.

### Mock Mode (Zero Token Spend)

To develop or demo the UI without touching the live LLM budget, set `MOCK_LLM=1` in `.env.local` (or in the shell).

`MockLlmClient` (`lib/llm/mock.ts`) returns deterministic responses built from the input text and deliberately writes a flawed first Gherkin draft (omitting the last criterion and a `Then` step) so both the Validator fix loop and the Skeptic revision loop execute end-to-end. The UI displays a clear **Mock model** badge and banner.

### Replay Mode & Recording Replays

If the live API budget runs low during judging, the app supports a zero-spend **Replay Mode**:

```bash
# Record live runs for all four samples into public/replays/<id>.json (spends real tokens)
npm run record

# Or record a single sample
npm run record wallet-topup
```

Commit the generated `public/replays/*.json` files (they contain only the public `RunEvent` stream, never keys or settings), set `DEMO_MODE=replay` in Vercel, and redeploy. Visitors can then watch the recorded sample runs played back in real time, clearly labelled **Recorded run**, while `/api/run` returns `503`.

### Environment Variables

All environment variables are server-only and read in `lib/config.ts`. Never prefix any secret with `NEXT_PUBLIC_`.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `LITELLM_BASE_URL` | Yes (live mode) | — | HTTPS LiteLLM gateway base URL ending in `/v1`. |
| `LITELLM_API_KEY` | Yes (live mode) | — | LiteLLM API key. Server-only. |
| `LITELLM_MODEL` | No | `claude-sonnet-5-5` | Main model tier (Planner, Ambiguity Hunter, Test Designer, Skeptic). |
| `LITELLM_MODEL_FAST` | No | `claude-haiku` | Fast model tier (Analyst, Edge-Case Explorer, History Scout, Risk Ranker). |
| `GITHUB_TOKEN` | No | — | Fine-grained read-only GitHub token for public repos; raises GitHub API rate limits. |
| `DEMO_MODE` | No | `live` | Set to `replay` to disable live runs and serve recorded sample replays only. |
| `MOCK_LLM` | No | — | Set to `1` in local development to use `MockLlmClient`. |
| `PRICE_MAIN` | No | `3,15` | Override main-model estimate prices as `"input,output"` USD per million tokens. |
| `PRICE_FAST` | No | `1,5` | Override fast-model estimate prices as `"input,output"` USD per million tokens. |

---

## Testing, Verification & CI

### Scripts

| Command | What it runs |
| --- | --- |
| `npm run verify` | Full pre-commit gate: `check:secrets` -> `lint` -> `typecheck` -> `test` -> `build`. |
| `npm run check:secrets` | Scans all git-tracked and untracked non-ignored files for credentials and `.env` leaks. |
| `npm run lint` | ESLint (`eslint-config-next`). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm test` | Runs all 160 Vitest unit, replay, and pipeline tests (`vitest run`). |
| `npm run test:watch` | Interactive Vitest watch mode. |
| `npm run build` | Next.js production build. |
| `npm run record` | Records live sample runs into `public/replays/`. |

### Test Suite (160 Tests)

No test makes a live model call. Pipeline behaviour is verified by invoking the real `runPipeline()` against scripted `LlmClient` and `GitHubClient` fakes:

- **`tests/orchestrator.test.ts`** — End-to-end step order, parallel specialist execution, Validator `extend` and `fix` loops, Skeptic revision loop, retaining the earlier valid suite when a revision fails checks, loop caps (`maxFixRounds`, `maxReviseRounds`, `maxHistorySearches`, `maxOutputRetries`), token budget stops, soft/hard deadlines, abort cancellation, graceful degradation on optional step failures, and quote/citation verification.
- **`tests/tools.test.ts`** — Gherkin parsing (`Rule`, `Background`, `Scenario Outline`, `Examples`, priority tag injection), coverage checks and validation message formatting, GitHub URL validation & search-term sanitization, and all four exporters (CSV injection neutralisation, Playwright comment escaping, Markdown escaping, uncovered edge-case reporting).
- **`tests/clarification.test.ts`** — Code-owned `@needs-clarification` stripping and re-tagging across tags, comments, doc strings, Windows line endings, and invalid drafts.
- **`tests/core.test.ts`** — JSON/fence extraction, loose quote matching, Zod schema coercion/capping, rate limiter sliding windows & pruning, concurrency gate, and `isSameOrigin` / `readBodyLimited` checks.
- **`tests/replays.test.ts`** — Validates that every built-in sample has a complete, passing recorded replay in `public/replays/<id>.json` with all four export files.

### Continuous Integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request (Node 22, `contents: read`):
1. `npm ci`
2. `npm run check:secrets`
3. `npm run lint`
4. `npm run typecheck`
5. `npm test`
6. `npm run build`

---

## Deployment

The app is deployed on **Vercel** directly from `main`:

1. Connect the repository in Vercel and configure the environment variables (`LITELLM_BASE_URL`, `LITELLM_API_KEY`, optional `LITELLM_MODEL`, `LITELLM_MODEL_FAST`, `GITHUB_TOKEN`, `DEMO_MODE`).
2. Redeploy after changing any environment variable (changes only apply to new deployments).
3. `app/api/run/route.ts` exports `maxDuration = 300` (Vercel Hobby with Fluid Compute), while `LIMITS.runHardStopMs` aborts cleanly at `285 s`.
4. `vercel.json` enables `supportsCancellation: true` for `app/api/run/route.ts`.

---

## Project Layout & Design Principles

```text
app/
  layout.tsx             Root layout, metadata, bundled @fontsource fonts, skip link
  page.tsx               Static landing page, output overview, pipeline map, guardrails
  globals.css            Theme tokens, pixel/sans/mono utility styles
  icon.svg               App icon
  api/
    run/route.ts         POST: origin/size/schema checks, rate limiting, NDJSON stream
    status/route.ts      GET: dynamic server mode and input limit (no secret values)
components/
  Workbench.tsx          Case picker, story/GitHub form, stats strip, mode notices
  Timeline.tsx           11-step agent roster and live timeline with tool & loop rows
  Results.tsx            6-tab results viewer (Questions, Criteria, Feature, Plan, Exports, Log)
  useRun.ts              NDJSON stream reader, replay player, AbortController, reducer
  PixelIcon.tsx          SVG pixel-art inspector emblem
lib/
  orchestrator.ts        Pipeline order, parallelism, bounded loops, graceful degradation
  config.ts              Single source of truth for env config, LIMITS, RATE_LIMITS, prices
  samples.ts             Built-in one-click demo stories and public GitHub issue
  ratelimit.ts           RateLimiter interface, MemoryRateLimiter, ConcurrencyGate
  security.ts            Origin check, streaming body size limiter, client IP extractor
  agents/
    registry.ts          Static step metadata (id, name, kind, tier, maxTokens) shared with UI
    base.ts              Single LLM call site: metering, timeout, retry cap, untrusted() wrapper
    planner.ts           Planner prompt, schema call, neutral fallback
    analyst.ts           Analyst prompt, AC-n assignment, source-quote verification
    ambiguity.ts         Ambiguity Hunter prompt, quote check, severity sort, prompt formatter
    edgecases.ts         Edge-Case Explorer prompt, EC-n assignment, AC ID filtering
    history.ts           History Scout 2-turn search + lesson extraction, issue-number check
    designer.ts          Test Designer prompt (initial/extend/fix/revise) + appendScenarios
    skeptic.ts           Skeptic adversarial review prompt + code-enforced major verdict
    ranker.ts            Risk Ranker prompt, P1-P3 merge, fallback ranking
  llm/
    types.ts             LlmClient, LlmRequest, LlmResponse interfaces
    index.ts             Client factory (Mock vs LiteLLM)
    litellm.ts           OpenAI SDK adapter for LiteLLM + error translation (sole SDK import)
    mock.ts              Deterministic local stand-in model that triggers both loops
    usage.ts             Per-run token budget enforcement and cost estimator
  tools/
    github.ts            GitHubClient interface, FetchGitHubClient, strict URL/query guards
    gherkin.ts           @cucumber/gherkin parser wrapper and safe priority tagger
    coverage.ts          Coverage & scenario-structure checker + concise timeline summary
    clarification.ts     Code-owned @needs-clarification tag normalization
    exporters.ts         Markdown plan, .feature, Playwright stubs, and Jira CSV builders
  core/
    types.ts             Shared domain & RunEvent types (zero runtime imports; client-safe)
    schemas.ts           Zod schemas for every agent reply and API request
    errors.ts            UserFacingError, BudgetError, AgentOutputError, toUserMessage
    json.ts              Fence/JSON extraction and normalized quote matching
    text.ts              Single-line truncation and list joining helpers
scripts/
  check-secrets.mjs      Credential & .env leak scanner
  record-replays.ts      CLI script to record live sample runs for replay mode
tests/
  orchestrator.test.ts   Scripted-model pipeline & loop-cap tests
  tools.test.ts          Gherkin, coverage, GitHub, and exporter tests
  clarification.test.ts  @needs-clarification ownership tests
  core.test.ts           Schema, JSON, rate-limiter, and security helper tests
  replays.test.ts        Validates recorded sample replays under public/replays/
public/replays/          Committed live recordings for DEMO_MODE=replay fallback
docs/
  ROADMAP.md             Phased milestones and checklist
  screenshot-hero.png    Landing page screenshot
  screenshot-run.png     Completed live run screenshot
```

### Extending the Pipeline

The codebase follows SOLID boundaries so components can be added or swapped without editing core internals:

- **Add a new agent:** Create `lib/agents/<name>.ts` calling `runJsonAgent` or `runFencedAgent`, register its metadata in `lib/agents/registry.ts` (the UI roster and landing page read the same registry), wire it in `lib/orchestrator.ts`, and add a scripted-model test in `tests/orchestrator.test.ts`.
- **Swap the model provider:** Implement `LlmClient` (`lib/llm/types.ts`) and return it from `lib/llm/index.ts`. Only `lib/llm/litellm.ts` imports the OpenAI SDK.
- **Move to distributed rate limiting:** Implement `RateLimiter` (`lib/ratelimit.ts`) backed by Redis or Vercel KV and swap it into `app/api/run/route.ts` without touching the request handler logic.

---

## Honest Limits & Known Trade-Offs

- **Drafts for human review, not a replacement for QA.** Agents can still misread nuance, miss implicit domain rules, or produce a `Then` step that is technically valid Gherkin yet weakly observable (only the Skeptic catches semantics, not the deterministic Validator).
- **In-memory rate limiting.** `MemoryRateLimiter` lives in each serverless instance's memory, so on Vercel it slows abuse rather than enforcing a strict global cap across cold instances. The hard spending limit is the LiteLLM key's own budget.
- **Throughput.** A full run performs 7 to 11+ model calls (up to ~13 with retries). Against a 60 requests/minute gateway limit, sustained throughput is roughly 5 new runs per minute.
- **Estimated on-screen cost.** Displayed USD values are calculated from configured token prices (`PRICE_MAIN`, `PRICE_FAST`) rather than real-time gateway billing APIs.
- **No database or persistence.** Nothing pasted by a visitor is stored on the server; closing or resetting the page clears the run unless the user downloads the exports.
- **Live cancellation & Jira import.** Server-side cancellation (`supportsCancellation`) is configured and tested with scripted models, and Jira CSV generation is unit-tested, but neither has been verified against live Vercel abort telemetry or a live Jira Cloud import wizard yet.
- **No guarantee that Skeptic notes were fully resolved.** The `Addressed in the revision` badge indicates that a revised suite passed the automated Gherkin parser and coverage checks, not a second semantic re-audit by the Skeptic.

---

## Hackathon Compliance

| SSI Agent-A-Thon 2026 Rule | How Spec Interrogator Meets It |
| --- | --- |
| Agentic, ideally multi-agent | 8 specialized LLM agents, 5 deterministic code tool modules, parallel execution, and 2 bounded self-verification feedback loops visible live in the UI. |
| Individual work, own repo, own Vercel account | Built individually by Syed Muhammad Ahmad; public repo and personal Vercel project. |
| Public or made-up data only | Three invented sample stories + one public GitHub issue; no client or company data anywhere in code, samples, tests, or screenshots. |
| API keys kept out of git | Server-side environment variables only; enforced locally and in CI by `scripts/check-secrets.mjs`. |
| Safe AI coding agent configuration | `.claude/settings.json` enforces `acceptEdits` mode (never full auto) and denies reading `.env*` files. |
| Live public URL | https://spec-interrogator.vercel.app |

Built with Claude Code and Cursor.
