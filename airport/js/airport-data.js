/**
 * Skyline International Airport (Demo) — Lost & Found Inventory and Business Logic.
 *
 * Pure ES module with zero DOM dependencies so the exact same inventory, search,
 * desk-info, and validation logic can be shared by:
 *   1. The local airport website UI (js/airport-page.js)
 *   2. Local site actions (site-actions.js)
 *   3. Read-only cross-origin bridge actions (bridge/bridge-actions.js)
 *
 * DEMO NOTICE: All records and desk details in this module are fictional static
 * demonstration data. Static JavaScript files are publicly readable in the browser;
 * never store real passenger data, serial numbers, document numbers, or secret
 * verification attributes here.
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
  bags: ["bag", "bags", "luggage", "carry-on"],
  electronics: ["electronic", "electronics", "device", "devices", "tech"],
  documents: ["document", "documents", "paperwork", "travel docs"],
  accessories: ["accessory", "accessories", "personal item"],
});

/**
 * Fictional Airport Lost & Found desk information matching index.html.
 */
const DESK_INFO = Object.freeze({
  partnerId: "airport",
  name: "Skyline International Airport (Demo)",
  shortName: "Skyline Intl Airport",
  deskLocation: "Terminal 2 · Arrivals Level, Concourse B, Recovery Desk L-04 (adjacent to Ground Transport Exit 3)",
  terminals: Object.freeze([
    "Terminal 1 — Domestic Concourse A & Security",
    "Terminal 2 — International Gates B–C & Arrivals Desk L-04",
    "Terminal 3 — Baggage Claim 1–8 & Express Rail Platform",
  ]),
  operatingHours: "Daily, 06:00 – 22:00 local time (including public holidays)",
  phone: "+1 (555) 014-8200",
  email: "lostfound@skyline-airport.example",
  claimBaseUrl: "http://127.0.0.1:8082/#track-claim",
  isDemo: true,
  demoDisclaimer:
    "Fictional demonstration desk details only. Skyline International Airport is not a real airport and is not connected to real airport systems.",
});

/**
 * Six fictional recovered-item records matching the six items in index.html.
 * Contains only general, non-sensitive public attributes.
 */
const RECOVERED_ITEMS = Object.freeze([
  Object.freeze({
    id: "AIR-2026-0412",
    category: "accessories",
    title: "Black leather bifold wallet",
    description: "Matte black leather wallet with a metallic clasp, recovered near gate seating.",
    location: "Terminal 2 · Gate B14",
    dateFound: "2026-12-12",
    displayDate: "Dec 12, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["black", "matte", "leather", "bifold", "wallet", "metallic", "clasp", "terminal 2", "gate b14"]),
  }),
  Object.freeze({
    id: "AIR-2026-0418",
    category: "electronics",
    title: "Wireless over-ear headphones",
    description: "Charcoal over-ear noise-cancelling headphones inside a zippered fabric travel case.",
    location: "Terminal 1 · Security Lane 4",
    dateFound: "2026-12-13",
    displayDate: "Dec 13, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["charcoal", "dark", "wireless", "over-ear", "noise-cancelling", "headphones", "fabric", "zippered", "case", "terminal 1", "security"]),
  }),
  Object.freeze({
    id: "AIR-2026-0421",
    category: "bags",
    title: "Olive canvas weekend backpack",
    description: "Medium olive-green canvas backpack with twin brass buckles and padded shoulder straps.",
    location: "Terminal 3 · Baggage Carousel 6",
    dateFound: "2026-12-13",
    displayDate: "Dec 13, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["olive", "green", "canvas", "weekend", "backpack", "bag", "brass", "buckles", "straps", "terminal 3", "baggage"]),
  }),
  Object.freeze({
    id: "AIR-2026-0425",
    category: "documents",
    title: "Navy travel document wallet",
    description: "Folded navy-blue travel folio containing boarding pass sleeve and travel itinerary booklet.",
    location: "Terminal 2 · Immigration Hall",
    dateFound: "2026-12-14",
    displayDate: "Dec 14, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["navy", "blue", "folded", "travel", "document", "folio", "wallet", "boarding", "itinerary", "terminal 2", "immigration"]),
  }),
  Object.freeze({
    id: "AIR-2026-0429",
    category: "electronics",
    title: "13-inch silver laptop in grey sleeve",
    description: "Slim silver notebook computer inside a padded heather-grey felt protective sleeve.",
    location: "Terminal 1 · Lounge Seating West",
    dateFound: "2026-12-14",
    displayDate: "Dec 14, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["13-inch", "silver", "laptop", "notebook", "computer", "grey", "gray", "felt", "padded", "sleeve", "terminal 1", "lounge"]),
  }),
  Object.freeze({
    id: "AIR-2026-0433",
    category: "accessories",
    title: "Tortoiseshell eyeglasses in hard case",
    description: "Prescription frames with amber tortoiseshell rims stored inside a forest-green hard case.",
    location: "Terminal 3 · Express Rail Concourse",
    dateFound: "2026-12-15",
    displayDate: "Dec 15, 2026",
    status: "held_at_desk",
    characteristics: Object.freeze(["tortoiseshell", "amber", "brown", "eyeglasses", "glasses", "frames", "prescription", "green", "hard", "case", "terminal 3", "rail"]),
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
 * words and keeping single-digit numbers (such as "3" in "Terminal 3").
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
 * Preserves numeric tokens like "3" in "Terminal 3", drops filler stop words
 * when other meaningful tokens are present, and deduplicates repeated terms so
 * repeated words cannot inflate relevance scores.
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
 * Supports:
 * - exact word match
 * - prefix match for tokens of 4+ chars (e.g. "headphone" -> "headphones")
 * - conservative plural-to-singular match (e.g. "wallets" -> "wallet", "cases" -> "case")
 * Prevents short words like "red" from falsely matching inside "recovered" or "zippered".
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
 * Return a fresh copy of the fictional Airport Lost & Found desk information.
 *
 * :return: plain JSON desk metadata
 */
export function getDeskInfo() {
  return {
    partnerId: DESK_INFO.partnerId,
    name: DESK_INFO.name,
    shortName: DESK_INFO.shortName,
    deskLocation: DESK_INFO.deskLocation,
    terminals: [...DESK_INFO.terminals],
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
 * Search the Airport Lost & Found inventory by free-text query and/or category.
 *
 * Matches against item title, category (including synonyms), general description,
 * location, and non-sensitive item characteristics. Validates inputs and returns
 * {ok: false, reason, field} on invalid arguments without throwing.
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
  // Anti-noise guard: requires at least one shared core object concept or valid location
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
    demoNotice: "Fictional demonstration inventory only. Not connected to any real airport.",
  };
}

/**
 * In-memory store for simulated local demo lost reports and claim requests.
 * No data is sent to a backend; ownership is never automatically approved.
 */
export class AirportDeskStore {
  constructor() {
    this.claims = new Map();
    this.reports = new Map();
    this.nextClaimNumber = 1001;
    this.nextReportNumber = 5001;
  }

  /**
   * Read-only validation for a simulated claim request.
   *
   * :param input: { itemId, descriptionNote }
   * :return: { ok: true, item } or { ok: false, field, reason }
   */
  validateClaimRequest(input) {
    if (!input || typeof input !== "object") {
      return { ok: false, field: "itemId", reason: "Claim request details are required." };
    }
    const itemId = typeof input.itemId === "string" ? input.itemId.trim().toUpperCase() : "";
    if (!itemId) {
      return { ok: false, field: "itemId", reason: "Provide a valid airport item reference (for example, AIR-2026-0412)." };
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
        reason: "Provide a brief general description (at least 10 characters) so Airport staff know what to verify at the desk.",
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
   * Always remains pending manual verification by Airport staff.
   *
   * :param input: { itemId, descriptionNote }
   * :return: simulated claim receipt or refusal
   */
  submitClaimRequest(input) {
    const check = this.validateClaimRequest(input);
    if (!check.ok) return check;

    const claimRef = `CLM-SKY-${this.nextClaimNumber}`;
    this.nextClaimNumber += 1;

    const record = {
      claimRef,
      itemId: check.item.id,
      itemTitle: check.item.title,
      itemLocation: check.item.location,
      status: "pending_airport_verification",
      statusLabel: "Pending verification by Airport staff",
      nextStep:
        "Visit Skyline International Airport Terminal 2, Recovery Desk L-04 (demo) with this reference so staff can verify ownership directly.",
      submittedAt: new Date().toISOString().slice(0, 10),
      isSimulatedDemo: true,
    };

    this.claims.set(claimRef, record);
    return {
      ok: true,
      claim: { ...record },
      demoDisclaimer:
        "Simulated local demo claim only. Ownership is not automatically approved and no real airport system was contacted.",
    };
  }

  /**
   * Look up a simulated claim reference (CLM-SKY-...) or demo item reference (AIR-2026-...).
   *
   * :param reference: reference string entered by the visitor
   * :return: simulated status summary or refusal
   */
  checkClaimStatus(reference) {
    if (typeof reference !== "string" || !reference.trim()) {
      return {
        ok: false,
        field: "ref",
        reason: "Enter a demo claim reference (e.g., CLM-SKY-1001) or recovered item code (e.g., AIR-2026-0412).",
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
        statusLabel: "Held at Airport Desk — Ownership verification required",
        stage: 1,
        detail: `Recovered at ${item.location} on ${item.displayDate}. Ownership must be verified directly with Airport Lost & Found staff (simulated demo).`,
        isSimulatedDemo: true,
      };
    }

    return {
      ok: false,
      field: "ref",
      reason: `No simulated demo claim or item found for "${cleanRef}". Try one of the recovered item codes above (such as AIR-2026-0412).`,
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
      return { ok: false, field: "location", reason: "Enter the last-seen airport location (2 to 120 characters)." };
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
    const reportRef = `RPT-SKY-${this.nextReportNumber}`;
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
      demoDisclaimer: "Simulated local demo report only. Stored in memory for this browser tab and not submitted to any real airport system.",
    };
  }
}
