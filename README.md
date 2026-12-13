# LostLink – Lost anywhere. Found everywhere.

**LostLink** is an AI-powered, decentralized multi-agent lost-and-found discovery platform built for the **Open Agentic Web Challenge** using the Worldwide Agentic Web MVP Profile 0.3 specification.

> **Demo Notice:** All partner organizations, inventories, and claim workflows in LostLink are **fictional demonstrations** hosted as static websites. LostLink does not connect to real-world airports, hotels, taxi services, or shopping malls, and its static partner claim forms are **simulated demo workflows** (not real or secure ownership verification).

---

## Problem & Objective

When a traveler loses an item during a trip, they typically have to search and file separate reports across an airport, taxi company, hotel, and shopping mall.

With **LostLink**, a user reports a lost item once. The **LostLink Coordinator** discovers and communicates with independently operated partner agentic websites—obtaining explicit user consent before contacting each partner—collects potential matches, ranks them deterministically, and links the user directly to the respective partner's website for claim submission.

---

## Architecture Summary

LostLink consists of **five independent, static Open Agentic Websites**, each with a **single front agent** running in the visitor's browser:

| Website | Fictional Demo Organization | Planned Local Origin | Role |
|---|---|---|---|
| **LostLink Coordinator** | LostLink | `http://localhost:8081` | Lost-item intake, consent-gated partner coordination, deterministic ranking (`rank_matches`), and partner claim handoff |
| **Airport Agent** | Skyline International Airport (Demo) | `http://127.0.0.1:8082` | Independent airport lost-and-found website with read-only bridge search & simulated local `#claim` page |
| **Hotel Agent** | Harborview Grand Hotel (Demo) | `http://127.0.0.1:8083` | Independent hotel lost-and-found website with read-only bridge search & simulated local `#claim` page |
| **Taxi Agent** | MetroCab Co-op (Demo) | `http://127.0.0.1:8084` | Independent taxi lost-and-found website with read-only bridge search & simulated local `#claim` page |
| **Mall Agent** | Westgate Galleria Mall (Demo) | `http://127.0.0.1:8085` | Independent mall lost-and-found website with read-only bridge search & simulated local `#claim` page |

### Key Principles & Boundaries
- **Decentralized by design:** No centralized agent directory or shared backend database. Each partner publishes its own `agent-manifest.json`, `.network.json`, and read-only `bridge/bridge-actions.js`.
- **Consent before contact:** Before contacting any partner origin, the browser runtime displays a consent card previewing the partner label, host, and the first 140 characters of the peer request. Peer requests are kept concise and PII-free.
- **Exact origin permissions:** Each partner's read-only bridge action restricts `callerOrigins` to the exact LostLink Coordinator origin (no `"*"` wildcard).
- **BYOK & key isolation:** The visitor's LLM API key stays in the Coordinator's browser session and is sent only to the visitor's chosen LLM router—never to partner sites. Runtime LLM provider selection is deferred until runtime configuration.
- **Transparent status reporting:** Partner outcomes distinguish `matched`, `no_match`, `declined`, `not_contacted`, `unreachable`, and `error`.
- **Static demo limitations:** Static JavaScript datasets are publicly readable in the browser. Sensitive verification fields are omitted from search responses to model good data minimization, while real-world deployments require an authenticated backend for protected records and ownership verification.

For full technical details, shared JSON contracts, and security boundaries, see [docs/architecture.md](docs/architecture.md).

---

## Planned Development Stages (10-Day Roadmap)

Four team members rotate on a **one-member-per-day** schedule:

| Day | Assigned Member | Planned Stage |
|---|---|---|
| **Day 1** | Member 1 | Finalize approved architecture ([docs/architecture.md](docs/architecture.md)) and project README *(Complete)* |
| **Day 2** | Member 2 | Verify local ports `8081`–`8085`; build and validate the **Airport** partner blueprint |
| **Day 3** | Member 3 | Build and validate the **Hotel** and **Taxi** partner websites |
| **Day 4** | Member 4 | Build and validate the **Mall** partner website and helper build/check scripts |
| **Day 5** | Member 1 | Build the **LostLink Coordinator** UI, local actions, and deterministic match ranker |
| **Day 6** | Member 2 | Author Coordinator HOCON/manifest linking all 4 partners and configure runtime LLM defaults |
| **Day 7** | Member 3 | End-to-end 5-origin local integration testing (Allow/Decline, zero-match, and failure states) |
| **Day 8** | Member 4 | Security, privacy, origin-restriction, and UX audit across all 5 websites |
| **Day 9** | Member 1 | Deploy all 5 websites to 5 distinct public HTTPS origins with CORS headers and verify live |
| **Day 10** | Member 2 | Finalize documentation, rehearse demo scenarios, and prepare hackathon submission |

---

## Current Repository Layout (Day 1)

```text
lostlink/
├── README.md
└── docs/
    └── architecture.md
```

Application websites (`coordinator/`, `partners/*`) and helper scripts (`scripts/`) will be created starting on Day 2 after review.
