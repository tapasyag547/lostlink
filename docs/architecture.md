# LostLink — System Architecture

- **Project:** LostLink — Lost anywhere. Found everywhere.
- **Specification Baseline:** Worldwide Agentic Web MVP Profile 0.3 (`docs/worldwide_agentic_web_mvp_spec.md`) and `skills/agentify-website`
- **Implementation Status:** Coordinator (`coordinator/`) and Airport Partner (`airport/`) are operational; Hotel, Taxi, and Mall remain planned integrations.
- **Scope:** Non-production static, browser-executed multi-agent demonstration using fictional data only.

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

| Website | Network Name & Front Agent | Status | `peer_policy` / `allowed_peers` | Local Actions (`site-actions.js`) | Bridge Actions (`bridge-actions.js`) | Bridge `callerOrigins` |
|---|---|---|---|---|---|---|
| **LostLink Coordinator** | `lostlink_coordinator` / `lostlink_coordinator` | **Operational** | `closed` / `[Airport, Hotel, Taxi, Mall origins]` | `get_coordinator_state` (`read`), `save_lost_report` (`write`), `rank_matches` (`write`, updates visible results panels) | None | N/A |
| **Airport Partner** *(Skyline International Airport — Demo)* | `airport_lost_found` / `airport_lost_found_agent` | **Operational** | `closed` / `[]` | `get_desk_info` (`read`), `search_found_items` (`read`), `check_claim_status` (`read`), `submit_lost_report` (`irreversible`, simulated local demo workflow) | `search_found_items` (`read`), `get_desk_info` (`read`) | Exact Coordinator origin only (`["http://localhost:8081"]` locally) |
| **Hotel Partner** *(Harborview Grand Hotel — Demo)* | `hotel_lost_found` / `hotel_lost_found_agent` | **Planned** | `closed` / `[]` | Planned | `search_found_items` (`read`), `get_desk_info` (`read`) | Exact Coordinator origin only (`["http://localhost:8081"]` locally) |
| **Taxi Partner** *(MetroCab Co-op — Demo)* | `taxi_lost_found` / `taxi_lost_found_agent` | **Planned** | `closed` / `[]` | Planned | `search_found_items` (`read`), `get_desk_info` (`read`) | Exact Coordinator origin only (`["http://localhost:8081"]` locally) |
| **Mall Partner** *(Westgate Galleria Mall — Demo)* | `mall_lost_found` / `mall_lost_found_agent` | **Planned** | `closed` / `[]` | Planned | `search_found_items` (`read`), `get_desk_info` (`read`) | Exact Coordinator origin only (`["http://localhost:8081"]` locally) |

---

## 4. Local Development Origin Table

> **Pre-implementation requirement:** Ports `8081`–`8085` must be checked for availability on the development machine before serving or configuring the local sites.

| Site | Local Origin | Published Network URL (Local) | Partner Claim Page Base URL (Local) | Local Cookie Isolation Role |
|---|---|---|---|---|
| **LostLink Coordinator** | `http://localhost:8081` | `http://localhost:8081/lostlink_coordinator` | *(None — links out to partners)* | Runs on `localhost` so the runtime's loopback BYOK key cookie is never sent to `127.0.0.1` partner origins |
| **Airport Partner** *(Operational)* | `http://127.0.0.1:8082` | `http://127.0.0.1:8082/airport_lost_found` | `http://127.0.0.1:8082/#track-claim` | Distinct origin on `127.0.0.1`; `callerOrigins: ["http://localhost:8081"]` |
| **Hotel Partner** *(Planned)* | `http://127.0.0.1:8083` | `http://127.0.0.1:8083/hotel_lost_found` | `http://127.0.0.1:8083/#track-claim` | Distinct origin on `127.0.0.1`; `callerOrigins: ["http://localhost:8081"]` |
| **Taxi Partner** *(Planned)* | `http://127.0.0.1:8084` | `http://127.0.0.1:8084/taxi_lost_found` | `http://127.0.0.1:8084/#track-claim` | Distinct origin on `127.0.0.1`; `callerOrigins: ["http://localhost:8081"]` |
| **Mall Partner** *(Planned)* | `http://127.0.0.1:8085` | `http://127.0.0.1:8085/mall_lost_found` | `http://127.0.0.1:8085/#track-claim` | Distinct origin on `127.0.0.1`; `callerOrigins: ["http://localhost:8081"]` |

For public deployment, these five local origins will be replaced with five distinct HTTPS static origins, and `tools`, `link_labels`, `allowed_peers`, `callerOrigins`, and `claimUrl` will be updated and rebuilt.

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
Implemented identically in `airport/site-actions.js` and `airport/bridge/bridge-actions.js`:
```json
{
  "query": "black leather wallet",
  "category": "accessories"
}
```
- Both `query` (string, max 200 chars) and `category` (`"all"`, `"bags"`, `"electronics"`, `"documents"`, `"accessories"`) are optional and **omitted** when not needed.
- `query` carries only short item keywords, color, or terminal/zone hints—never dates or generic venue words (such as `"airport"`).
- Contains zero PII fields; extra keys are rejected (`additionalProperties: false`).

### 6.2 Partner Search Response (`search_found_items`)
Implemented in `airport/js/airport-data.js` (`searchFoundItems()`):
```json
{
  "ok": true,
  "partner": {
    "partnerId": "airport",
    "name": "Skyline International Airport (Demo)",
    "shortName": "Skyline Intl Airport",
    "deskLocation": "Terminal 2 · Arrivals Level, Concourse B, Recovery Desk L-04 (adjacent to Ground Transport Exit 3)",
    "terminals": [
      "Terminal 1 — Domestic Concourse A & Security",
      "Terminal 2 — International Gates B–C & Arrivals Desk L-04",
      "Terminal 3 — Baggage Claim 1–8 & Express Rail Platform"
    ],
    "operatingHours": "Daily, 06:00 – 22:00 local time (including public holidays)",
    "phone": "+1 (555) 014-8200",
    "email": "lostfound@skyline-airport.example",
    "claimBaseUrl": "http://127.0.0.1:8082/#track-claim",
    "isDemo": true,
    "demoDisclaimer": "Fictional demonstration desk details only. Skyline International Airport is not a real airport and is not connected to real airport systems."
  },
  "queryEcho": {
    "query": "black leather wallet",
    "category": "accessories"
  },
  "totalMatches": 1,
  "matches": [
    {
      "id": "AIR-2026-0412",
      "category": "accessories",
      "categoryLabel": "Accessories",
      "title": "Black leather bifold wallet",
      "description": "Matte black leather wallet with a metallic clasp, recovered near gate seating.",
      "location": "Terminal 2 · Gate B14",
      "dateFound": "2026-12-12",
      "displayDate": "Dec 12, 2026",
      "status": "held_at_desk",
      "verificationRequired": true,
      "claimUrl": "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412"
    }
  ],
  "demoNotice": "Fictional demonstration inventory only. Not connected to any real airport."
}
```
- Optional `queryEcho` properties (`query`, `category`) are omitted when empty or `"all"`.
- Every `claimUrl` points directly to the originating partner website (`http://127.0.0.1:8082/#track-claim?ref=...` for the operational Airport partner; planned partners at `:8083`, `:8084`, and `:8085` follow the same `#track-claim` convention).
- Sensitive verification attributes (serial numbers, ID/card contents, hidden markings, lock-screen details, finder contact info) are excluded from search responses.

### 6.3 Coordinator Ranked Output (`rank_matches`, local `effect: "write"`)
Implemented in `coordinator/js/coordinator-data.js` (`rankMatches()`) and registered in `coordinator/site-actions.js` as a reversible page-local `write` (it updates the visible Partner Status and Ranked Results panels). `rank_matches` accepts `report` (`category`, `description`, and optional `color`, `dateLost`, `keywords`, `locationHints`) and `partnerResults` (items with `itemRef`, `title`, and optional `category`, `description`, `color`, `location`, `dateFound`, `claimUrl`).

Example output (Airport active; Hotel, Taxi, and Mall shown as `not_contacted` planned integrations):
```json
{
  "ok": true,
  "report": {
    "category": "accessories",
    "description": "Black leather bifold wallet",
    "color": "black",
    "dateLost": "2026-12-12",
    "locationHints": ["Terminal 2"]
  },
  "reportTokenCount": 6,
  "rankedMatches": [
    {
      "rank": 1,
      "score": 100,
      "confidence": "high",
      "partnerId": "airport",
      "partnerName": "Skyline International Airport (Demo)",
      "itemRef": "AIR-2026-0412",
      "title": "Black leather bifold wallet",
      "matchReasons": [
        "Exact category match (accessories) [+30]",
        "Keyword overlap (black, leather, bifold, wallet, terminal, 2; 6/6 report tokens) [+40]",
        "Explicit color match (black) [+15]",
        "Found on same day or within 1 day of 2026-12-12 [+15]"
      ],
      "claimUrl": "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412",
      "claimUrlFallbackUsed": false,
      "category": "accessories",
      "description": "Matte black leather wallet with a metallic clasp, recovered near gate seating.",
      "location": "Terminal 2 · Gate B14",
      "dateFound": "2026-12-12"
    }
  ],
  "partnerStatuses": [
    {
      "partnerId": "airport",
      "partnerName": "Skyline International Airport (Demo)",
      "websiteUrl": "http://127.0.0.1:8082/",
      "status": "matched",
      "matchCount": 1
    },
    {
      "partnerId": "hotel",
      "partnerName": "Harborview Grand Hotel (Demo)",
      "websiteUrl": "http://127.0.0.1:8083/",
      "status": "not_contacted",
      "matchCount": 0
    },
    {
      "partnerId": "taxi",
      "partnerName": "MetroCab Co-op (Demo)",
      "websiteUrl": "http://127.0.0.1:8084/",
      "status": "not_contacted",
      "matchCount": 0
    },
    {
      "partnerId": "mall",
      "partnerName": "Westgate Galleria Mall (Demo)",
      "websiteUrl": "http://127.0.0.1:8085/",
      "status": "not_contacted",
      "matchCount": 0
    }
  ],
  "rejectedPartnerIds": [],
  "demoDisclaimer": "Fictional demonstration results only. LostLink does not verify ownership; open the originating partner website to complete a simulated demo claim."
}
```
- Optional fields on each ranked match (`category`, `description`, `location`, `dateFound`) and optional `reason` on each `partnerStatuses` entry are omitted when absent.
- `claimUrlFallbackUsed` indicates whether the Coordinator replaced a missing or non-matching partner-origin URL with the canonical partner `#track-claim?ref=...` URL.

#### Allowed `partnerStatuses[].status` Values
| Status | Meaning |
|---|---|
| `matched` | Partner searched successfully and returned one or more candidate matches. |
| `no_match` | Partner searched successfully and returned zero matches. |
| `declined` | Visitor declined the consent card; no request was sent to the partner. |
| `not_contacted` | Partner was skipped (for example, outside the user's reported travel path or a planned integration not yet operational). |
| `unreachable` | Partner could not be fetched (offline, network error, or missing CORS headers). |
| `error` | Partner loaded but failed validation, bridge execution, model execution, or composition deadline before contact. |

---

## 7. Security and Privacy Limitations

1. **Static JavaScript Datasets Are Publicly Accessible (Fictional Demo Data Only):**
   - Because the websites are statically hosted, each partner's client-side dataset (such as `airport/js/airport-data.js`) is publicly readable in the browser (via DevTools or direct HTTP GET).
   - **Fictional demo data only** is used, clearly labeled as fictional. We make **no claim** that any attributes stored in static JavaScript files are private or secure.
2. **Response Minimization vs. Real-World Authenticated Backends:**
   - Omitting sensitive verification details from `search_found_items` demonstrates response-level data minimization in the demo.
   - In a real-world deployment handling real lost-and-found records, protected inventory records and ownership verification **must** be served behind an authenticated backend (e.g., partner API or authenticated MCP server), never in static client-side files.
3. **Simulated Demo Workflows (No Real Ownership Verification):**
   - Partner claim tracking (`#track-claim` / `check_claim_status`) and lost-item report submission (`#report-lost` / `submit_lost_report`) are explicitly labeled as **simulated in-memory demo workflows**. They do not perform real or secure ownership verification.
4. **BYOK API Key Handling & Browser Storage Limitations:**
   - Visitor LLM API keys stay in the browser on the active site's origin and are sent directly to the visitor's chosen LLM endpoint. Partner bridge frames never receive the key and cannot override the active router or model.
   - Hosting the Coordinator on `localhost` and partners on `127.0.0.1` prevents the runtime's loopback host cookie from crossing to partner bridge frames.
   - Browser-side BYOK storage is intended for local development and evaluation only; it is **not** hardened secret management and does not make the prototype production-ready.
5. **Untrusted Peer Replies & `sly_data` Boundaries:**
   - `sly_data` is deny-by-default across origins (`allow.to_downstream` is never configured).
   - Coordinator instructions forbid placing PII in peer requests, retain `dateLost` locally for deterministic ranking while omitting dates from partner search queries, and treat partner replies strictly as untrusted data (never rendering partner-supplied forms). Because the runtime does not filter free-text peer requests, visitors review the 140-character consent card preview before approving.
6. **Runtime Operational Limits:**
   - The official runtime enforces a maximum of **4 partner calls per turn** (1 per partner network) and a 90-second turn timer (paused while waiting on consent cards).
   - The runtime does not impose a fetch timeout on a partner server that accepts a connection and hangs; reliable static hosting mitigates this.

---

## 8. Current Repository Structure

```text
lostlink/
├── README.md                              # Project overview, setup, security & demo guide
├── docs/
│   └── architecture.md                    # System architecture specification (this document)
├── coordinator/                           # Operational — http://localhost:8081
│   ├── index.html
│   ├── styles.css
│   ├── site.js
│   ├── site-actions.js
│   ├── chat-follow.js
│   ├── lostlink_coordinator.hocon
│   ├── lostlink_coordinator.network.json  # Generated
│   ├── agent-manifest.json
│   ├── links.json
│   ├── agent-mcp.json                     # Generated
│   ├── .well-known/                       # Generated
│   ├── bridge/                            # Generated (no shared bridge actions)
│   ├── js/                                # coordinator-data.js, coordinator-page.js, app.js
│   ├── runtime/                           # Copied unchanged from skills/agentify-website/runtime/
│   └── tests/                             # coordinator.test.mjs
└── airport/                               # Operational — http://127.0.0.1:8082
    ├── index.html
    ├── styles.css
    ├── site.js
    ├── site-actions.js
    ├── chat-follow.js
    ├── airport_lost_found.hocon
    ├── airport_lost_found.network.json    # Generated
    ├── agent-manifest.json
    ├── links.json
    ├── agent-mcp.json                     # Generated
    ├── .well-known/                       # Generated
    ├── bridge/                            # bridge-actions.js (callerOrigins: ["http://localhost:8081"]) + generated files
    ├── js/                                # airport-data.js, airport-page.js, app.js
    ├── runtime/                           # Copied unchanged from skills/agentify-website/runtime/
    └── tests/                             # airport.test.mjs
```

Planned partner directories (`hotel/`, `taxi/`, `mall/`) are not yet implemented; their target origins (`127.0.0.1:8083`–`8085`) are pre-declared in the Coordinator's closed peer policy for future integration.
