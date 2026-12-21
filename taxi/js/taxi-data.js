/**
 * MetroCab Co-op (Demo) — Lost & Found Inventory and Business Logic.
 *
 * Pure ES module with zero DOM dependencies so the exact same inventory, search,
 * desk-info, and validation logic can be shared by:
 *   1. The local taxi website UI (js/taxi-page.js)
 *   2. Local site actions (site-actions.js)
 *   3. Read-only cross-origin bridge actions (bridge/bridge-actions.js)
 *
 * DEMO NOTICE: All records and desk details in this module are fictional static
 * demonstration data. Static JavaScript files are publicly readable in the browser;
 * never store real passenger data, trip receipts, payment details, driver records,
 * serial numbers, or secret verification attributes here.
 */

import {
  GENERIC_STOP_WORDS,
  getColorFamilies,
  getLocationConcepts,
  getObjectConcepts,
  intersectSets,
  isColorWord,
  isFuzzyWordMatch,
} from "./search-lexicon.js";

export const VALID_CATEGORIES = Object.freeze([
  "bags",
  "electronics",
  "documents",
  "accessories",
]);

const CATEGORY_LABELS = Object.freeze({
  bags: "Bags",
  electronics: "Electronics",
  documents: "Documents",
  accessories: "Accessories",
});

const CATEGORY_SYNONYMS = Object.freeze({
  bags: ["bag", "bags", "satchel", "messenger", "luggage"],
  electronics: ["electronic", "electronics", "device", "devices", "tech"],
  documents: ["document", "documents", "paperwork", "folder", "binder"],
  accessories: ["accessory", "accessories", "personal item"],
});

/**
 * Fictional Taxi Dispatch Lost & Found desk information.
 */
const DESK_INFO = Object.freeze({
  partnerId: "taxi",
  name: "MetroCab Co-op (Demo)",
  shortName: "MetroCab Co-op",
  deskLocation: "Central Dispatch Depot · Bay 4, Passenger Recovery Window (near Union Transit Plaza)",
  areas: Object.freeze([
    "Airport Express Corridor — Arrivals Pickup Lanes & Highway Shuttle Runs",
    "Downtown Financial Loop — Business District Ranks & Curbside Drop-offs",
    "Central Rail Station Rank — North Plaza Taxi Stand & Commuter Transfers",
    "Harborfront & Civic Center — Evening Waterfront & Theatre Routes",
    "Midtown Hotel Zone — Commercial Drop-off & Shift-End Fleet Inspection",
  ]),
  operatingHours: "Daily, 07:00 – 22:00 local time (24-hour driver drop-box at Central Dispatch Depot)",
  phone: "+1 (555) 019-7400",
  email: "dispatch-lostfound@metrocab-coop.example",
  claimBaseUrl: "http://127.0.0.1:8084/#track-claim",
  isDemo: true,
  demoDisclaimer:
    "Fictional demonstration desk details only. MetroCab Co-op is not a real taxi service and is not connected to real dispatch or fleet systems.",
});

/**
 * Six fictional recovered-item records across MetroCab Co-op routes and vehicle areas.
 * Contains only general, non-sensitive public exterior attributes.
 */
const RECOVERED_ITEMS = Object.freeze([
  Object.freeze({
    id: "TAX-2026-0501",
    category: "accessories",
    title: "Yellow compact folding umbrella",
    description: "Bright yellow windproof folding umbrella with a matte black rubberized handle and wrist strap, recovered from the rear passenger footwell.",
    location: "Airport Express Corridor · Rear Footwell",
    dateFound: "2026-12-12",
    displayDate: "Dec 12, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["yellow", "bright", "compact", "folding", "windproof", "umbrella", "matte", "black", "handle", "strap", "express", "corridor", "rear", "footwell"]),
  }),
  Object.freeze({
    id: "TAX-2026-0504",
    category: "electronics",
    title: "Matte slate portable power bank",
    description: "Slim dark grey 10,000mAh portable battery charger with a built-in USB-C cable, recovered between rear seat cushions.",
    location: "Downtown Financial Loop · Backseat Cushion",
    dateFound: "2026-12-13",
    displayDate: "Dec 13, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["matte", "slate", "dark", "grey", "gray", "portable", "power", "bank", "powerbank", "battery", "charger", "usb-c", "cable", "downtown", "financial", "loop", "backseat", "cushion"]),
  }),
  Object.freeze({
    id: "TAX-2026-0508",
    category: "bags",
    title: "Charcoal commuter messenger bag",
    description: "Structured dark charcoal nylon shoulder messenger bag with reflective piping and padded divider, recovered from the rear trunk.",
    location: "Central Rail Station Rank · Rear Trunk",
    dateFound: "2026-12-13",
    displayDate: "Dec 13, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["charcoal", "dark", "black", "nylon", "commuter", "shoulder", "messenger", "bag", "satchel", "reflective", "central", "rail", "station", "rank", "rear", "trunk"]),
  }),
  Object.freeze({
    id: "TAX-2026-0512",
    category: "accessories",
    title: "Dark brown leather keyring pouch",
    description: "Compact stitched brown leather key pouch with a brass zip pull and metal split ring, recovered on the rear passenger seat.",
    location: "Harborfront Night Route · Rear Passenger Seat",
    dateFound: "2026-12-14",
    displayDate: "Dec 14, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["dark", "brown", "leather", "stitched", "keyring", "key", "keys", "keychain", "pouch", "brass", "zip", "ring", "harborfront", "route", "rear", "seat"]),
  }),
  Object.freeze({
    id: "TAX-2026-0515",
    category: "documents",
    title: "Burgundy zippered document folder",
    description: "Slim burgundy synthetic-leather A4 document folder containing printed conference handouts and blank meeting notes, recovered from the seat-back pocket.",
    location: "Civic Center Corridor · Seat-Back Pocket",
    dateFound: "2026-12-14",
    displayDate: "Dec 14, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["burgundy", "maroon", "red", "zippered", "leather", "a4", "document", "folder", "folio", "binder", "handouts", "notes", "civic", "center", "corridor", "seat-back", "pocket"]),
  }),
  Object.freeze({
    id: "TAX-2026-0519",
    category: "electronics",
    title: "Black 10-inch e-reader tablet in teal cover",
    description: "Lightweight matte black e-reader tablet tucked inside a magnetic teal folding folio cover, recovered from the rear passenger seat.",
    location: "Midtown Hotel Zone · Backseat",
    dateFound: "2026-12-15",
    displayDate: "Dec 15, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["black", "matte", "10-inch", "e-reader", "ereader", "reader", "tablet", "ebook", "teal", "blue", "green", "magnetic", "folio", "cover", "midtown", "zone", "backseat"]),
  }),
]);

/**
 * Format a category slug into its display label.
 *
 * :param category: lowercase category slug
 * :return: human-readable category label
 */
export function categoryLabel(category) {
  return CATEGORY_LABELS[category] || "Other";
}

/**
 * Return a safe public copy of an inventory item (no internal search tags).
 *
 * :param item: internal RECOVERED_ITEMS entry
 * :return: plain JSON object safe for public display or bridge return
 */
function toPublicItem(item) {
  return {
    id: item.id,
    category: item.category,
    categoryLabel: categoryLabel(item.category),
    title: item.title,
    description: item.description,
    location: item.location,
    dateFound: item.dateFound,
    displayDate: item.displayDate,
    status: item.status,
    verificationRequired: true,
    claimUrl: `${DESK_INFO.claimBaseUrl}?ref=${encodeURIComponent(item.id)}`,
  };
}

const STOP_WORDS = GENERIC_STOP_WORDS;

/**
 * Split text into normalized lowercase words, splitting hyphens into separate
 * words and keeping numeric tokens (such as "10" in "10-inch").
 *
 * :param text: raw string
 * :return: array of normalized words
 */
function extractWords(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 2 || /^\d+$/.test(word));
}

/**
 * Tokenize a user search query into unique, meaningful lowercase search terms.
 * Preserves numeric tokens, drops filler stop words when meaningful tokens are
 * present, and deduplicates repeated terms.
 *
 * :param text: raw search string
 * :return: array of unique normalized query tokens
 */
function tokenize(text) {
  const words = extractWords(text);
  const meaningful = words.filter((word) => !STOP_WORDS.has(word));
  const selected = meaningful.length > 0 ? meaningful : words;
  return Array.from(new Set(selected));
}

/**
 * Check whether a query token matches any word in a field's word list.
 * Supports exact word match, 4+ char prefix match, and conservative plural-to-singular match.
 *
 * :param fieldWords: array of normalized words from an item field
 * :param token: normalized query token
 * :return: true if matched
 */
function fieldMatchesToken(fieldWords, token) {
  const singularCandidates = [];
  if (token.length >= 5 && token.endsWith("es")) {
    singularCandidates.push(token.slice(0, -2), token.slice(0, -1));
  } else if (token.length >= 5 && token.endsWith("s") && !token.endsWith("ss")) {
    singularCandidates.push(token.slice(0, -1));
  }

  for (const word of fieldWords) {
    if (word === token) return true;
    if (token.length >= 4 && word.startsWith(token)) return true;
    for (const candidate of singularCandidates) {
      if (word === candidate) return true;
    }
  }
  return false;
}

function fieldMatchesTokenFuzzy(fieldWords, token) {
  if (isColorWord(token)) return false;
  for (const word of fieldWords) {
    if (isFuzzyWordMatch(token, word)) return true;
  }
  return false;
}

/**
 * Return a fresh copy of the fictional Taxi Lost & Found desk information.
 *
 * :return: plain JSON desk metadata
 */
export function getDeskInfo() {
  return {
    partnerId: DESK_INFO.partnerId,
    name: DESK_INFO.name,
    shortName: DESK_INFO.shortName,
    deskLocation: DESK_INFO.deskLocation,
    areas: [...DESK_INFO.areas],
    operatingHours: DESK_INFO.operatingHours,
    phone: DESK_INFO.phone,
    email: DESK_INFO.email,
    claimBaseUrl: DESK_INFO.claimBaseUrl,
    isDemo: DESK_INFO.isDemo,
    demoDisclaimer: DESK_INFO.demoDisclaimer,
  };
}

/**
 * Return all six fictional recovered items as public-safe copies.
 *
 * :return: array of public item objects
 */
export function getAllFoundItems() {
  return RECOVERED_ITEMS.map(toPublicItem);
}

/**
 * Search the MetroCab Co-op Lost & Found inventory by free-text query and/or category.
 *
 * Tier 1: Strict all-token AND matching across ID, title, category/synonyms,
 * characteristics, description, and location.
 * Tier 2: Concept/synonym, bounded-typo, and partial-overlap fallback with anti-noise
 * object or pure-location anchor guards when Tier 1 finds nothing.
 *
 * :param query: optional free-text search string (max 200 chars)
 * :param category: optional category slug ("all" or one of VALID_CATEGORIES)
 * :return: structured search result object
 */
export function searchFoundItems(query = "", category = "all") {
  if (typeof query !== "string") {
    return { ok: false, field: "query", reason: "Search query must be text." };
  }
  const cleanQuery = query.trim();
  if (cleanQuery.length > 200) {
    return {
      ok: false,
      field: "query",
      reason: "Search query must be 200 characters or fewer.",
    };
  }

  if (typeof category !== "string") {
    return { ok: false, field: "category", reason: "Category must be text." };
  }
  const cleanCategory = category.trim().toLowerCase();
  if (cleanCategory !== "all" && cleanCategory !== "" && !VALID_CATEGORIES.includes(cleanCategory)) {
    return {
      ok: false,
      field: "category",
      reason: `Unsupported category "${cleanCategory}". Choose all, bags, electronics, documents, or accessories.`,
    };
  }

  const activeCategory = cleanCategory === "" ? "all" : cleanCategory;
  const cleanQueryLower = cleanQuery.toLowerCase();
  const tokens = tokenize(cleanQuery);

  const scored = [];
  const preparedItems = [];

  for (const item of RECOVERED_ITEMS) {
    if (activeCategory !== "all" && item.category !== activeCategory) {
      continue;
    }

    if (tokens.length === 0) {
      scored.push({ item, score: 1 });
      continue;
    }

    const idText = item.id.toLowerCase();
    if (idText === cleanQueryLower) {
      scored.push({ item, score: 100 });
      continue;
    }

    const titleWords = extractWords(item.title);
    const descWords = extractWords(item.description);
    const locWords = extractWords(item.location);
    const catWords = extractWords(`${item.category} ${(CATEGORY_SYNONYMS[item.category] || []).join(" ")}`);
    const charWords = extractWords(item.characteristics.join(" "));
    preparedItems.push({ item, idText, titleWords, descWords, locWords, catWords, charWords });

    let score = 0;
    let matchedTokens = 0;

    for (const token of tokens) {
      let tokenMatched = false;
      if (token.length >= 4 && idText.includes(token)) {
        score += 5;
        tokenMatched = true;
      }
      if (fieldMatchesToken(titleWords, token)) {
        score += 4;
        tokenMatched = true;
      }
      if (fieldMatchesToken(catWords, token)) {
        score += 3;
        tokenMatched = true;
      }
      if (fieldMatchesToken(charWords, token)) {
        score += 3;
        tokenMatched = true;
      }
      if (fieldMatchesToken(descWords, token)) {
        score += 2;
        tokenMatched = true;
      }
      if (fieldMatchesToken(locWords, token)) {
        score += 2;
        tokenMatched = true;
      }
      if (tokenMatched) {
        matchedTokens += 1;
      }
    }

    // Tier 1: Exact all-token match
    if (matchedTokens === tokens.length) {
      scored.push({ item, score: score + matchedTokens });
    }
  }

  let matchMode = "exact";

  // Tier 2: Synonym, concept, bounded-typo, and partial-overlap fallback when Tier 1 finds nothing.
  // Anti-noise guard: requires at least one shared core object concept or pure location
  // concept (never matches on pure colors or unrelated nouns).
  if (scored.length === 0 && tokens.length > 0) {
    matchMode = "partial";
    const queryObjectConcepts = getObjectConcepts(tokens, { allowFuzzy: true });
    const queryLocationConcepts = getLocationConcepts(tokens, { allowFuzzy: true });
    const queryColorFamilies = getColorFamilies(tokens, { allowFuzzy: true });
    const nonColorTokens = tokens.filter((t) => !isColorWord(t) && getColorFamilies([t], { allowFuzzy: true }).size === 0);

    for (const entry of preparedItems) {
      const { item, titleWords, descWords, locWords, catWords, charWords } = entry;
      const itemAllWords = [...titleWords, ...descWords, ...charWords, ...catWords];
      const itemObjectConcepts = getObjectConcepts(itemAllWords);
      const itemLocationConcepts = getLocationConcepts([...locWords, ...charWords]);
      const itemColorFamilies = getColorFamilies([...titleWords, ...descWords, ...charWords]);

      const sharedObjects = intersectSets(queryObjectConcepts, itemObjectConcepts);
      const sharedLocations = intersectSets(queryLocationConcepts, itemLocationConcepts);
      const sharedColors = intersectSets(queryColorFamilies, itemColorFamilies);

      let directNonColorMatches = 0;
      let fuzzyNonColorMatches = 0;
      for (const token of nonColorTokens) {
        if (
          fieldMatchesToken(titleWords, token) ||
          fieldMatchesToken(charWords, token) ||
          fieldMatchesToken(descWords, token) ||
          fieldMatchesToken(locWords, token)
        ) {
          directNonColorMatches += 1;
        } else if (
          fieldMatchesTokenFuzzy(titleWords, token) ||
          fieldMatchesTokenFuzzy(charWords, token) ||
          fieldMatchesTokenFuzzy(descWords, token) ||
          fieldMatchesTokenFuzzy(locWords, token)
        ) {
          fuzzyNonColorMatches += 1;
        }
      }

      const hasObjectAnchor = sharedObjects.length > 0;
      const hasLocationOnlyAnchor =
        sharedLocations.length > 0 &&
        queryObjectConcepts.size === 0 &&
        nonColorTokens.length > 0 &&
        nonColorTokens.every((t) => getLocationConcepts([t], { allowFuzzy: true }).size > 0);
      if (!hasObjectAnchor && !hasLocationOnlyAnchor) {
        continue;
      }

      let partialScore =
        sharedObjects.length * 6 +
        directNonColorMatches * 4 +
        fuzzyNonColorMatches * 3 +
        sharedLocations.length * 3 +
        sharedColors.length * 2;

      // Penalize explicit color conflicts without discarding plausible object candidates.
      if (queryColorFamilies.size > 0 && itemColorFamilies.size > 0 && sharedColors.length === 0) {
        partialScore = Math.max(1, partialScore - 3);
      }

      scored.push({ item, score: partialScore });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.item.dateFound.localeCompare(a.item.dateFound));

  const queryEcho = {};
  if (cleanQuery) queryEcho.query = cleanQuery;
  if (activeCategory !== "all") queryEcho.category = activeCategory;

  return {
    ok: true,
    partner: getDeskInfo(),
    queryEcho,
    matchMode: scored.length > 0 ? matchMode : "none",
    totalMatches: scored.length,
    matches: scored.map((entry) => toPublicItem(entry.item)),
    demoNotice: "Fictional demonstration inventory only. Not connected to any real taxi service.",
  };
}

/**
 * In-memory store for simulated local demo lost reports and claim requests.
 * No data is sent to a backend; ownership is never automatically approved.
 */
export class TaxiDeskStore {
  constructor() {
    this.claims = new Map();
    this.reports = new Map();
    this.nextClaimNumber = 3001;
    this.nextReportNumber = 7001;
  }

  /**
   * Reset all in-tab simulated claims and reports (used for session isolation on New chat).
   */
  reset() {
    this.claims.clear();
    this.reports.clear();
    this.nextClaimNumber = 3001;
    this.nextReportNumber = 7001;
  }

  /**
   * Read-only validation for a simulated claim request.
   *
   * :param input: { itemId, descriptionNote }
   * :return: { ok: true, item, note } or { ok: false, field, reason }
   */
  validateClaimRequest(input) {
    if (!input || typeof input !== "object") {
      return { ok: false, field: "itemId", reason: "Claim request details are required." };
    }
    const itemId = typeof input.itemId === "string" ? input.itemId.trim().toUpperCase() : "";
    if (!itemId) {
      return { ok: false, field: "itemId", reason: "Provide a valid taxi item reference (for example, TAX-2026-0501)." };
    }
    const item = RECOVERED_ITEMS.find((entry) => entry.id === itemId);
    if (!item) {
      return { ok: false, field: "itemId", reason: `No demo item found with reference "${itemId}".` };
    }
    const note = typeof input.descriptionNote === "string" ? input.descriptionNote.trim() : "";
    if (note.length < 10) {
      return {
        ok: false,
        field: "descriptionNote",
        reason: "Provide a brief general description (at least 10 characters) so MetroCab dispatch staff know what to verify at the depot.",
      };
    }
    if (note.length > 400) {
      return {
        ok: false,
        field: "descriptionNote",
        reason: "Description note must be 400 characters or fewer.",
      };
    }
    return { ok: true, item, note };
  }

  /**
   * Submit a simulated local claim request.
   * Always remains pending manual verification by MetroCab Dispatch staff.
   *
   * :param input: { itemId, descriptionNote }
   * :return: simulated claim receipt or refusal
   */
  submitClaimRequest(input) {
    const check = this.validateClaimRequest(input);
    if (!check.ok) return check;

    const claimRef = `CLM-MTC-${this.nextClaimNumber}`;
    this.nextClaimNumber += 1;

    const record = {
      claimRef,
      itemId: check.item.id,
      itemTitle: check.item.title,
      itemLocation: check.item.location,
      status: "pending_dispatch_verification",
      statusLabel: "Pending verification by MetroCab Dispatch staff",
      nextStep:
        "Visit MetroCab Co-op Central Dispatch Depot, Bay 4 Passenger Recovery Window (demo) with this reference so staff can verify ownership directly.",
      submittedAt: new Date().toISOString().slice(0, 10),
      isSimulatedDemo: true,
    };

    this.claims.set(claimRef, record);
    return {
      ok: true,
      claim: { ...record },
      demoDisclaimer:
        "Simulated local demo claim only. Ownership is not automatically approved and no real taxi dispatch system was contacted.",
    };
  }

  /**
   * Look up a simulated claim reference (CLM-MTC-...) or demo item reference (TAX-2026-...).
   *
   * :param reference: reference string entered by the visitor
   * :return: simulated status summary or refusal
   */
  checkClaimStatus(reference) {
    if (typeof reference !== "string" || !reference.trim()) {
      return {
        ok: false,
        field: "ref",
        reason: "Enter a demo claim reference (e.g., CLM-MTC-3001) or recovered item code (e.g., TAX-2026-0501).",
      };
    }
    const cleanRef = reference.trim().toUpperCase();
    if (cleanRef.length > 40) {
      return { ok: false, field: "ref", reason: "Reference code must be 40 characters or fewer." };
    }

    if (this.claims.has(cleanRef)) {
      const claim = this.claims.get(cleanRef);
      return {
        ok: true,
        kind: "claim",
        reference: claim.claimRef,
        itemId: claim.itemId,
        itemTitle: claim.itemTitle,
        status: claim.status,
        statusLabel: claim.statusLabel,
        stage: 2,
        detail: claim.nextStep,
        isSimulatedDemo: true,
      };
    }

    const item = RECOVERED_ITEMS.find((entry) => entry.id === cleanRef);
    if (item) {
      return {
        ok: true,
        kind: "item",
        reference: item.id,
        itemId: item.id,
        itemTitle: item.title,
        status: "held_at_desk_pending_claim",
        statusLabel: "Held at Central Dispatch Depot — Ownership verification required",
        stage: 1,
        detail: `Recovered at ${item.location} on ${item.displayDate}. Ownership must be verified directly with MetroCab Dispatch staff (simulated demo).`,
        isSimulatedDemo: true,
      };
    }

    return {
      ok: false,
      field: "ref",
      reason: `No simulated demo claim or item found for "${cleanRef}". Try one of the recovered item codes above (such as TAX-2026-0501).`,
    };
  }

  /**
   * Read-only validation for a simulated local lost-item report.
   * Modifies no state so confirmation dialogs can check inputs before opening.
   *
   * :param input: { category, description, location, date }
   * :return: { ok: true, reportData } or { ok: false, field, reason }
   */
  validateLostReport(input) {
    if (!input || typeof input !== "object") {
      return { ok: false, field: "category", reason: "Lost item report details are required." };
    }
    const allowed = [...VALID_CATEGORIES, "other"];
    const category = typeof input.category === "string" ? input.category.trim().toLowerCase() : "";
    if (!allowed.includes(category)) {
      return { ok: false, field: "category", reason: "Select a valid item category." };
    }

    const description = typeof input.description === "string" ? input.description.trim() : "";
    if (description.length < 8) {
      return { ok: false, field: "description", reason: "Describe the lost item using at least 8 characters." };
    }
    if (description.length > 500) {
      return { ok: false, field: "description", reason: "Item description must be 500 characters or fewer." };
    }

    const location = typeof input.location === "string" ? input.location.trim() : "";
    if (location.length < 2 || location.length > 120) {
      return { ok: false, field: "location", reason: "Enter the last-seen taxi route or cabin area (2 to 120 characters)." };
    }

    const date = typeof input.date === "string" ? input.date.trim() : "";
    const parsedDate = Date.parse(date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate) || new Date(parsedDate).toISOString().slice(0, 10) !== date) {
      return { ok: false, field: "date", reason: "Choose a valid approximate date (YYYY-MM-DD)." };
    }

    return {
      ok: true,
      reportData: { category, description, location, date },
    };
  }

  /**
   * Record a simulated local lost-item report in memory and check for potential matches.
   *
   * :param input: { category, description, location, date }
   * :return: simulated report receipt with potential matches, or refusal
   */
  submitLostReport(input) {
    const check = this.validateLostReport(input);
    if (!check.ok) return check;

    const { category, description, location, date } = check.reportData;
    const reportRef = `RPT-MTC-${this.nextReportNumber}`;
    this.nextReportNumber += 1;

    const searchCategory = VALID_CATEGORIES.includes(category) ? category : "all";
    const matchSearch = searchFoundItems(`${description} ${location}`, searchCategory);

    const report = {
      reportRef,
      category,
      description,
      location,
      date,
      status: "logged_demo",
      isSimulatedDemo: true,
    };
    this.reports.set(reportRef, report);

    return {
      ok: true,
      report: { ...report },
      potentialMatches: matchSearch.ok ? matchSearch.matches : [],
      demoDisclaimer: "Simulated local demo report only. Stored in memory for this browser tab and not submitted to any real taxi service.",
    };
  }
}
