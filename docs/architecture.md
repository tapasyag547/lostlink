# LostLink — Approved System Architecture

**Project:** LostLink – Lost anywhere. Found everywhere.  
**Specification Baseline:** Worldwide Agentic Web MVP Profile 0.3 (`docs/worldwide_agentic_web_mvp_spec.md`) and `skills/agentify-website`  
**Status:** Approved Architecture (Day 1)  
**Scope:** Static, browser-executed multi-agent hackathon demonstration using fictional data only.

---

## 1. Architectural Overview

LostLink is a decentralized, multi-agent lost-and-found discovery platform composed of **five independent Open Agentic Websites**:

1. **LostLink Coordinator** — User-facing intake, consent-gated partner coordination, deterministic match ranking, and partner claim handoff.
2. **Airport Agent** — *Skyline International Airport (Fictional Demo)*
3. **Hotel Agent** — *Harborview Grand Hotel (Fictional Demo)*
4. **Taxi Agent** — *MetroCab Co-op (Fictional Demo)*
5. **Mall Agent** — *Westgate Galleria Mall (Fictional Demo)*

### Core Design Decisions
- **Five independent agentic websites:** Each partner operates its own standalone static website, publishes its own `agent-manifest.json` and `.network.json`, owns its own fictional dataset, and exposes its own read-only search capability. There is no centralized agent directory or shared backend database.
- **Single-front-agent architecture:** Every website uses a single front agent (no unnecessary internal sub-agents) to minimize model round trips, reduce token cost, and stay well within the browser runtime's 90-second turn limit and 4-partner-calls-per-turn cap.
- **Unchanged official browser runtime:** Each website copies `skills/agentify-website/runtime/` unchanged and uses the official build, validation, and serving scripts (`build_network.mjs`, `serve_site.mjs`, `check_partner.mjs`).
- **Exact `callerOrigins` enforcement:** Every partner bridge action allows **only** the exact LostLink Coordinator origin (`["http://localhost:8081"]` locally; the exact production HTTPS origin when deployed). Wildcard `"*"` permissions are not used.
- **Read-only partner bridges:** Partner bridge actions are strictly `effect: "read"`. No cross-origin write windows (`write-window.js`) are exposed.
- **Partner-owned claim handoff (simulated demo workflow):** Every match `claimUrl` points directly to the corresponding partner website, never to the Coordinator. Claim submission on each partner website is a **simulated demo workflow**—not real or cryptographically secure ownership verification.
- **Deferred runtime LLM provider selection:** The browser runtime's LLM provider/model (`llm_router` and `llm_config.model_name`) is completely separate from the coding assistant model and is deferred until runtime configuration. Visitors can always configure any CORS-enabled OpenAI-compatible BYOK provider in `⚙ AI model settings`.

---

## 2. System Topology

```mermaid
flowchart TB
    User["Visitor Browser (User-Selected BYOK LLM Provider)"]
    subgraph CoordOrigin["LostLink Coordinator (http://localhost:8081)"]
        C_UI["index.html + script.js (Intake Form & Ranked Results)"]
        C_Net["lostlink_coordinator.network.json (Single Front Agent)"]
        C_Act["site-actions.js: get_coordinator_state, save_lost_report, rank_matches"]
        C_RT["runtime/ (Browser Engine + Consent Cards)"]
    end

    User <--> C_UI
    C_UI <--> C_RT
    C_RT --> C_Net
    C_Net --> C_Act

    C_RT -- "Consent Card -> Read-Only Bridge (exact callerOrigins)" --> A_Org
    C_RT -- "Consent Card -> Read-Only Bridge (exact callerOrigins)" --> H_Org
    C_RT -- "Consent Card -> Read-Only Bridge (exact callerOrigins)" --> T_Org
    C_RT -- "Consent Card -> Read-Only Bridge (exact callerOrigins)" --> M_Org

    subgraph A_Org["Airport Agent (http://127.0.0.1:8082)"]
        A_Net["airport_lost_found.network.json"]
        A_Br["bridge-actions.js: search_found_items, get_desk_info (read)"]
        A_Data["Fictional Airport Dataset (Static Demo)"]
        A_Br --> A_Data
    end

    subgraph H_Org["Hotel Agent (http://127.0.0.1:8083)"]
        H_Net["hotel_lost_found.network.json"]
        H_Br["bridge-actions.js: search_found_items, get_desk_info (read)"]
        H_Data["Fictional Hotel Dataset (Static Demo)"]
        H_Br --> H_Data
    end

    subgraph T_Org["Taxi Agent (http://127.0.0.1:8084)"]
        T_Net["taxi_lost_found.network.json"]
        T_Br["bridge-actions.js: search_found_items, get_desk_info (read)"]
        T_Data["Fictional Taxi Dataset (Static Demo)"]
        T_Br --> T_Data
    end

    subgraph M_Org["Mall Agent (http://127.0.0.1:8085)"]
        M_Net["mall_lost_found.network.json"]
        M_Br["bridge-actions.js: search_found_items, get_desk_info (read)"]
        M_Data["Fictional Mall Dataset (Static Demo)"]
        M_Br --> M_Data
    end
```

---

## 3. Website Responsibilities & Network Configurations

| Website | Network Name & Front Agent | `peer_policy` / `allowed_peers` | Local Actions (`site-actions.js`) | Bridge Actions (`bridge-actions.js`) | Bridge `callerOrigins` |
|---|---|---|---|---|---|
| **LostLink Coordinator** | `lostlink_coordinator` / `lostlink_coordinator` | `closed` / `[Airport, Hotel, Taxi, Mall origins]` | `get_coordinator_state` (`read`), `save_lost_report` (`write`), `rank_matches` (`read`) | None | N/A |
| **Airport Agent** *(Skyline International Airport — Demo)* | `airport_lost_found` / `airport_lost_found_agent` | `closed` / `[]` | `get_desk_info` (`read`), `search_found_items` (`read`), `submit_claim_request` (`irreversible`, simulated local demo workflow) | `search_found_items` (`read`), `get_desk_info` (`read`) | Exact Coordinator origin only (`["http://localhost:8081"]` locally) |
| **Hotel Agent** *(Harborview Grand Hotel — Demo)* | `hotel_lost_found` / `hotel_lost_found_agent` | `closed` / `[]` | `get_desk_info` (`read`), `search_found_items` (`read`), `submit_claim_request` (`irreversible`, simulated local demo workflow) | `search_found_items` (`read`), `get_desk_info` (`read`) | Exact Coordinator origin only (`["http://localhost:8081"]` locally) |
| **Taxi Agent** *(MetroCab Co-op — Demo)* | `taxi_lost_found` / `taxi_lost_found_agent` | `closed` / `[]` | `get_desk_info` (`read`), `search_found_items` (`read`), `submit_claim_request` (`irreversible`, simulated local demo workflow) | `search_found_items` (`read`), `get_desk_info` (`read`) | Exact Coordinator origin only (`["http://localhost:8081"]` locally) |
| **Mall Agent** *(Westgate Galleria Mall — Demo)* | `mall_lost_found` / `mall_lost_found_agent` | `closed` / `[]` | `get_desk_info` (`read`), `search_found_items` (`read`), `submit_claim_request` (`irreversible`, simulated local demo workflow) | `search_found_items` (`read`), `get_desk_info` (`read`) | Exact Coordinator origin only (`["http://localhost:8081"]` locally) |

---

## 4. Local Development Origin Table

> **Pre-implementation requirement:** Ports `8081`–`8085` must be checked for availability on the development machine before serving or configuring the local sites.

| Site | Local Origin | Published Network URL (Local) | Partner Claim Page Base URL (Local) | Local Cookie Isolation Role |
|---|---|---|---|---|
| **LostLink Coordinator** | `http://localhost:8081` | `http://localhost:8081/lostlink_coordinator` | *(None — links out to partners)* | Runs on `localhost` so the runtime's loopback BYOK key cookie is never sent to `127.0.0.1` partner origins |
| **Airport Agent** | `http://127.0.0.1:8082` | `http://127.0.0.1:8082/airport_lost_found` | `http://127.0.0.1:8082/#claim` | Distinct origin on `127.0.0.1`; `callerOrigins: ["http://localhost:8081"]` |
| **Hotel Agent** | `http://127.0.0.1:8083` | `http://127.0.0.1:8083/hotel_lost_found` | `http://127.0.0.1:8083/#claim` | Distinct origin on `127.0.0.1`; `callerOrigins: ["http://localhost:8081"]` |
| **Taxi Agent** | `http://127.0.0.1:8084` | `http://127.0.0.1:8084/taxi_lost_found` | `http://127.0.0.1:8084/#claim` | Distinct origin on `127.0.0.1`; `callerOrigins: ["http://localhost:8081"]` |
| **Mall Agent** | `http://127.0.0.1:8085` | `http://127.0.0.1:8085/mall_lost_found` | `http://127.0.0.1:8085/#claim` | Distinct origin on `127.0.0.1`; `callerOrigins: ["http://localhost:8081"]` |

For public deployment (Day 9), these five local origins will be replaced with five distinct HTTPS static origins, and `tools`, `link_labels`, `allowed_peers`, `callerOrigins`, and `claimUrl` will be updated and rebuilt.

---

## 5. Communication and Consent Flow

```mermaid
sequenceDiagram
    actor User
    participant Coord as LostLink Coordinator (http://localhost:8081)
    participant Partner as Partner Site (e.g. Airport http://127.0.0.1:8082)
    participant Bridge as Partner Read-Only Bridge (Hidden iframe)

    User->>Coord: Reports lost item once (chat or intake form)
    Coord->>Coord: Extracts item traits (zero PII) & selects relevant partners
    Coord->>User: Consent Card: Partner label, host & first 140 chars of peer request
    alt User clicks Decline
        User-->>Coord: Decline
        Coord->>Coord: Records partner status as "declined" (zero network requests sent)
    else User clicks Allow
        User-->>Coord: Allow
        Coord->>Partner: GET agent-manifest.json & <partner>.network.json (CORS)
        alt Partner offline / CORS error / runtime failure
            Partner-->>Coord: Fetch failure or runtime error
            Coord->>Coord: Records partner status as "unreachable" or "error"
        else Partner loads successfully
            Coord->>Bridge: Loads bridge/action-bridge.html in hidden iframe
            Bridge->>Bridge: Verifies caller origin === http://localhost:8081 (exact match)
            Coord->>Coord: Runs partner front agent in visitor's browser (using visitor's chosen LLM router)
            Coord->>Bridge: Calls read-only search_found_items(args) via postMessage
            Bridge-->>Coord: Returns minimal candidate summaries + partner's own claimUrl (or empty list)
            Coord-->>Coord: Partner agent returns structured match summary (status "matched" or "no_match")
        end
    end
    Note over User,Coord: Repeat per selected partner (max 4 partner calls per visitor turn)
    Coord->>Coord: Calls local website_rank_matches(report, partnerResults)
    Coord->>User: Presents ranked matches, partner statuses (including declined/unreachable/error), and direct partner claim links
    User->>Partner: Navigates directly to partner website (#claim?ref=...) for simulated demo claim submission
```

### Protocol & Consent Clarifications
- **Consent card preview scope:** The browser runtime's consent card previews the partner's `link_labels` name, host, and the **first 140 characters of the peer request text**—not necessarily every structured search argument the partner agent later passes to its own bridge action. Coordinator instructions therefore keep peer requests concise (targeting under 140 characters) and strictly PII-free.
- **Zero pre-consent contact:** Nothing is fetched from a partner origin until the visitor clicks **Allow** (or **Always allow**, scoped to that host until page reload).
- **Clear failure vs. zero-match reporting:** A partner that cannot be reached (`unreachable`) or fails during execution (`error`) is reported separately from a partner that searched successfully and returned zero matches (`no_match`) or was declined by the user (`declined`).

---

## 6. Shared Data Contracts

All tool schemas conform strictly to the official runtime's supported JSON Schema subset (`additionalProperties: false`, bounded string/array lengths, no unsupported `pattern` keywords).

> **Optional field rule:** Omit optional unknown fields entirely rather than passing `null`, because the official runtime JSON Schema validator does not support nullable types.

### 6.1 Partner Search Input (`search_found_items`, `effect: "read"`)
```json
{
  "category": "wallet",
  "keywords": ["black", "leather", "clasp"],
  "color": "black",
  "dateFrom": "2026-12-11",
  "dateTo": "2026-12-13",
  "locationHint": "Terminal 2"
}
```
- Optional fields (`brand`, `color`, `dateFrom`, `dateTo`, `locationHint`, `category`) are **omitted** when unknown.
- Contains zero PII fields; extra keys are rejected (`additionalProperties: false`).

### 6.2 Partner Search Response (`search_found_items`)
```json
{
  "partner": {
    "id": "airport",
    "name": "Skyline International Airport (Demo)",
    "deskHours": "Daily 06:00–22:00",
    "claimBaseUrl": "http://127.0.0.1:8082/#claim"
  },
  "queryEcho": {
    "category": "wallet",
    "keywords": ["black", "leather", "clasp"]
  },
  "matches": [
    {
      "itemRef": "AIR-2026-0412",
      "category": "wallet",
      "title": "Black leather bifold wallet",
      "publicSummary": "Black leather wallet with metallic clasp found near gate seating.",
      "color": "black",
      "foundZone": "Terminal 2 – Gate Area",
      "foundDate": "2026-12-12",
      "foundTimeWindow": "17:00–19:00",
      "status": "held_at_desk",
      "verificationRequired": true,
      "claimUrl": "http://127.0.0.1:8082/#claim?ref=AIR-2026-0412",
      "claimInstructions": "Open Skyline International Airport's demo claim page with reference AIR-2026-0412 to submit a simulated claim request."
    }
  ]
}
```
- Optional fields (such as `brand`) are omitted when not applicable or unknown.
- Every `claimUrl` points directly to the corresponding partner website (`http://127.0.0.1:8082/#claim?ref=...` for Airport, `:8083` for Hotel, `:8084` for Taxi, `:8085` for Mall).
- Sensitive verification attributes (serial numbers, ID/card contents, hidden markings, lock-screen details, finder contact info) are excluded from search responses.

### 6.3 Coordinator Ranked Output (`rank_matches`, local `effect: "read"`)
```json
{
  "rankedMatches": [
    {
      "rank": 1,
      "score": 88,
      "confidence": "high",
      "partnerId": "airport",
      "partnerName": "Skyline International Airport (Demo)",
      "itemRef": "AIR-2026-0412",
      "title": "Black leather bifold wallet",
      "foundZone": "Terminal 2 – Gate Area",
      "foundDate": "2026-12-12",
      "matchReasons": [
        "Exact category match (wallet)",
        "Color match (black)",
        "Keyword overlap (leather, clasp)",
        "Found date within reported window"
      ],
      "claimUrl": "http://127.0.0.1:8082/#claim?ref=AIR-2026-0412"
    }
  ],
  "partnerStatuses": [
    { "partnerId": "airport", "partnerName": "Skyline International Airport (Demo)", "status": "matched", "matchCount": 1 },
    { "partnerId": "taxi", "partnerName": "MetroCab Co-op (Demo)", "status": "no_match", "matchCount": 0 },
    { "partnerId": "hotel", "partnerName": "Harborview Grand Hotel (Demo)", "status": "declined", "matchCount": 0 },
    { "partnerId": "mall", "partnerName": "Westgate Galleria Mall (Demo)", "status": "unreachable", "matchCount": 0, "reason": "Partner site could not be fetched." }
  ]
}
```

#### Allowed `partnerStatuses[].status` Values
| Status | Meaning |
|---|---|
| `matched` | Partner searched successfully and returned one or more candidate matches. |
| `no_match` | Partner searched successfully and returned zero matches. |
| `declined` | Visitor declined the consent card; no request was sent to the partner. |
| `not_contacted` | Partner was skipped as outside the user's reported travel path. |
| `unreachable` | Partner could not be fetched (offline, network error, or missing CORS headers). |
| `error` | Partner loaded but failed validation, bridge execution, or model execution. |

---

## 7. Security and Privacy Limitations

1. **Static JavaScript Datasets Are Publicly Accessible (Fictional Demo Data Only):**
   - Because all five websites are statically hosted, each partner's `inventory.js` file is publicly readable in the browser (via DevTools or direct HTTP GET).
   - **Fictional demo data only** is used across all five sites, clearly labeled as fictional. We make **no claim** that any attributes stored in static JavaScript files are private or secure.
2. **Response Minimization vs. Real-World Authenticated Backends:**
   - Omitting sensitive verification details from `search_found_items` demonstrates response-level data minimization in the demo.
   - In a real-world deployment handling real lost-and-found records, protected inventory records and ownership verification **must** be served behind an authenticated backend (e.g., partner API or authenticated MCP server), never in static client-side files.
3. **Simulated Claim Submission Workflow:**
   - Each partner's `#claim` form and `submit_claim_request` action are explicitly labeled as a **simulated demo workflow** (in-memory demo receipt only). They do not perform real or secure ownership verification.
4. **API Key & Credential Isolation:**
   - Visitor LLM API keys stay in the Coordinator's browser session and are sent only to the visitor's chosen LLM router. Partner sites never receive the key and cannot override the active router or model.
   - Locally, hosting the Coordinator on `localhost` and partners on `127.0.0.1` prevents the runtime's loopback host cookie from crossing to partner bridge frames.
5. **Untrusted Peer Replies & `sly_data` Boundaries:**
   - `sly_data` is deny-by-default across origins (`allow.to_downstream` is never configured).
   - Coordinator instructions forbid placing PII in peer requests and treat partner replies strictly as untrusted data (never rendering partner-supplied forms). Because the runtime does not filter free-text peer requests, visitors review the consent card preview before approving.
6. **Runtime Operational Limits:**
   - The official runtime enforces a maximum of **4 partner calls per turn** (1 per partner network) and a 90-second turn timer (paused while waiting on consent cards).
   - The runtime does not impose a fetch timeout on a partner server that accepts a connection and hangs; reliable static hosting mitigates this.

---

## 8. Ten-Day Implementation Roadmap

**Team arrangement:** Four team members (**Member 1**–**Member 4**), **one assigned member working per day**, in a balanced round-robin rotation (**Member 1:** 3 days, **Member 2:** 3 days, **Member 3:** 2 days, **Member 4:** 2 days).

| Day | Assigned Member | Focus & Deliverables | Exit / Handoff Criteria |
|---|---|---|---|
| **Day 1** | **Member 1** | **Architecture & Documentation** *(Complete)* — Finalize `lostlink/docs/architecture.md` and `lostlink/README.md`. | Approved architecture & docs committed; zero app code yet. |
| **Day 2** | **Member 2** | **Port Check & Airport Partner Blueprint** — Verify ports `8081`–`8085` are free. Build `partners/airport/` (UI, fictional dataset, `inventory.js`, `site-actions.js`, `bridge/bridge-actions.js` with `callerOrigins: ["http://localhost:8081"]`, `.hocon`, manifest, simulated `#claim` form, tests). | `build_network.mjs --check`, unit tests, and `check_partner.mjs` pass for Airport. |
| **Day 3** | **Member 3** | **Hotel & Taxi Partners** — Build `partners/hotel/` and `partners/taxi/` following the Airport blueprint, each with distinct fictional datasets, branding, read-only bridge actions, and simulated partner-hosted `#claim` flows. | Both sites pass `build_network.mjs --check`, unit tests, and `check_partner.mjs`. |
| **Day 4** | **Member 4** | **Mall Partner & Automation Scripts** — Build `partners/mall/` and scaffold `lostlink/scripts/` (`build_all.mjs`, `check_all.mjs`, `dev_serve.mjs`) wrapping the official skill scripts. | All 4 partner sites build and validate cleanly via `check_all.mjs`. |
| **Day 5** | **Member 1** | **Coordinator UI & Local Actions** — Build `coordinator/` UI (lost-item intake form, partner status view including failure states, ranked results view), `site-actions.js` (`get_coordinator_state`, `save_lost_report`, `rank_matches`), and deterministic ranker tests. | Coordinator local UI works without AI; all ranker and action unit tests pass. |
| **Day 6** | **Member 2** | **Coordinator Network & 4-Partner Linking** — Author `lostlink_coordinator.hocon`, `agent-manifest.json` (`allowed_peers` for `127.0.0.1:8082`–`8085`, `link_labels`, `{partner_rules}`), and `site.js`. Configure the team's chosen runtime LLM provider defaults. | Coordinator passes `build_network.mjs --check` and all Node tests. |
| **Day 7** | **Member 3** | **End-to-End 5-Origin Local Integration** — Run all 5 sites concurrently (`localhost:8081` + `127.0.0.1:8082`–`8085`). Test live BYOK flows: allow all 4, partial decline, zero matches (`no_match`), and offline partner (`unreachable`/`error`). | Verified end-to-end multi-agent search, consent cards, ranking, and partner claim handoff. |
| **Day 8** | **Member 4** | **Security, Privacy & UX Audit** — Verify exact `callerOrigins` rejection from unauthorized origins, concise `<140`-char peer requests, zero API-key/PII leakage, partner `claimUrl` accuracy, simulated-demo notices, and responsive polish. | Security & privacy checklist passed; UI polished across all 5 sites. |
| **Day 9** | **Member 1** | **Public HTTPS Static Deployment** — Deploy all 5 sites to 5 distinct HTTPS origins with required CORS `_headers`, update production URLs (`tools`, `link_labels`, `allowed_peers`, `callerOrigins`, `claimUrl`), rebuild, and verify live with `check_partner.mjs`. | All 5 public HTTPS sites pass live interop checks. |
| **Day 10** | **Member 2** | **Documentation, Demo Rehearsal & Submission** — Finalize `lostlink/README.md`, rehearse end-to-end demo scenarios across all 4 partners, and verify hackathon submission requirements. | Submission-ready repository, docs, and live demo. |

---

## 9. Planned Folder Structure

```text
lostlink/
├── README.md                              # Project overview, architecture summary, runbook & roadmap
├── docs/
│   └── architecture.md                    # This document
├── scripts/                               # Planned (Day 4)
│   ├── build_all.mjs
│   ├── check_all.mjs
│   └── dev_serve.mjs
├── coordinator/                           # Planned (Days 5–6) — http://localhost:8081
│   ├── index.html
│   ├── styles.css
│   ├── script.js
│   ├── site.js
│   ├── site-actions.js
│   ├── lostlink_coordinator.hocon
│   ├── lostlink_coordinator.network.json  # Generated
│   ├── agent-manifest.json
│   ├── links.json
│   ├── agent-mcp.json                     # Generated
│   ├── .well-known/                       # Generated
│   ├── bridge/                            # Generated (no shared bridge actions)
│   ├── runtime/                           # Copied unchanged from skills/agentify-website/runtime/
│   └── tests/
└── partners/                              # Planned (Days 2–4)
    ├── airport/                           # http://127.0.0.1:8082 (Skyline International Airport — Demo)
    ├── hotel/                             # http://127.0.0.1:8083 (Harborview Grand Hotel — Demo)
    ├── taxi/                              # http://127.0.0.1:8084 (MetroCab Co-op — Demo)
    └── mall/                              # http://127.0.0.1:8085 (Westgate Galleria Mall — Demo)
```
