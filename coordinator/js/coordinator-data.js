/**
 * LostLink Coordinator — Pure Business Logic, Partner Registry, and Deterministic Ranker.
 *
 * Zero DOM dependencies so the exact same validation, partner metadata, and deterministic
 * ranking logic can be shared by:
 *   1. The Coordinator UI (js/coordinator-page.js)
 *   2. Local site actions (site-actions.js in Phase 3C)
 *   3. Automated Node.js tests (tests/coordinator.test.mjs)
 *
 * SCORING FORMULA (Maximum 100 points):
 *   1. Category match (+30): Exact normalized match between report.category and
 *      candidate.category (when report.category is not "other").
 *   2. Keyword overlap (up to +40):
 *        Let D = unique normalized meaningful tokens from report.description,
 *                report.keywords, and report.locationHints (hyphens split,
 *                single digits preserved, stop words removed, deduplicated).
 *        Let M = number of tokens in D matched in candidate title, description,
 *                location, or category (word-boundary, 4+ char prefix, or
 *                conservative plural-to-singular match).
 *        keywordScore = D.length > 0 ? Math.round((M / D.length) * 40) : 0
 *   3. Explicit color match (+15): When report.color is provided and matches
 *      candidate.color, candidate.title, or candidate.description.
 *   4. Date proximity (up to +15):
 *        diffDays = |dateFound - dateLost| in whole calendar days.
 *        <= 1 day: +15 | <= 3 days: +8 | <= 7 days: +3 | > 7 days or missing: 0.
 *
 * CONFIDENCE TIERS:
 *   - high:   70–100
 *   - medium: 40–69
 *   - low:    0–39
 *
 * TIE-BREAKING ORDER:
 *   1. score descending
 *   2. dateFound descending
 *   3. partnerId ascending
 *   4. itemRef ascending
 *
 * DEMO NOTICE: All partner organizations are fictional demonstrations on local origins.
 * Partner replies are treated as untrusted data: partner IDs and claim URLs are strictly
 * validated against the canonical registry, and LLM-supplied scores are always ignored.
 */

import {
  GENERIC_STOP_WORDS,
  getColorFamilies,
  getLocationConcepts,
  getObjectConcepts,
  hasIdentifiableItemClue,
  intersectSets,
  isColorWord,
  isFuzzyWordMatch,
} from "./search-lexicon.js";

export const VALID_CATEGORIES = Object.freeze([
  "bags",
  "electronics",
  "documents",
  "accessories",
  "other",
]);

export const PARTNER_STATUSES = Object.freeze([
  "matched",
  "no_match",
  "declined",
  "not_contacted",
  "unreachable",
  "error",
]);

const STOP_WORDS = GENERIC_STOP_WORDS;

/**
 * Canonical registry of the four approved independent LostLink demo partners.
 */
const PARTNERS = Object.freeze([
  Object.freeze({
    id: "airport",
    name: "Skyline International Airport (Demo)",
    shortName: "Airport",
    origin: "http://127.0.0.1:8082",
    websiteUrl: "http://127.0.0.1:8082/",
    networkUrl: "http://127.0.0.1:8082/airport_lost_found",
    claimBaseUrl: "http://127.0.0.1:8082/#track-claim",
    coverage: "Terminals 1–3, security checkpoints, boarding gates & baggage claim",
    integrationStatus: "active",
    isDemo: true,
  }),
  Object.freeze({
    id: "hotel",
    name: "Harborview Grand Hotel (Demo)",
    shortName: "Hotel",
    origin: "http://127.0.0.1:8083",
    websiteUrl: "http://127.0.0.1:8083/",
    networkUrl: "http://127.0.0.1:8083/hotel_lost_found",
    claimBaseUrl: "http://127.0.0.1:8083/#track-claim",
    coverage: "Guest rooms, lobby, restaurant, pool & conference suites",
    integrationStatus: "active",
    isDemo: true,
  }),
  Object.freeze({
    id: "taxi",
    name: "MetroCab Co-op (Demo)",
    shortName: "Taxi",
    origin: "http://127.0.0.1:8084",
    websiteUrl: "http://127.0.0.1:8084/",
    networkUrl: "http://127.0.0.1:8084/taxi_lost_found",
    claimBaseUrl: "http://127.0.0.1:8084/#track-claim",
    coverage: "Fleet vehicles, airport/city corridors & dispatch depot",
    integrationStatus: "planned",
    isDemo: true,
  }),
  Object.freeze({
    id: "mall",
    name: "Westgate Galleria Mall (Demo)",
    shortName: "Mall",
    origin: "http://127.0.0.1:8085",
    websiteUrl: "http://127.0.0.1:8085/",
    networkUrl: "http://127.0.0.1:8085/mall_lost_found",
    claimBaseUrl: "http://127.0.0.1:8085/#track-claim",
    coverage: "Retail concourses, food court, cinema & parking decks",
    integrationStatus: "planned",
    isDemo: true,
  }),
]);

const PARTNER_BY_ID = new Map(PARTNERS.map((p) => [p.id, p]));

/**
 * Return fresh public copies of all four approved partners.
 *
 * :return: array of partner descriptors
 */
export function getPartners() {
  return PARTNERS.map((p) => ({ ...p }));
}

/**
 * Look up an approved partner by canonical id.
 *
 * :param partnerId: "airport", "hotel", "taxi", or "mall"
 * :return: partner copy or null
 */
export function getPartnerById(partnerId) {
  if (typeof partnerId !== "string") return null;
  const entry = PARTNER_BY_ID.get(partnerId.trim().toLowerCase());
  return entry ? { ...entry } : null;
}

/**
 * Check whether a string is a valid YYYY-MM-DD calendar date.
 *
 * :param value: candidate date string
 * :return: true if valid calendar date
 */
function isValidCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

/**
 * Split text into normalized lowercase words, splitting hyphens and preserving single digits.
 *
 * :param text: raw string
 * :return: array of normalized words
 */
export function extractWords(text) {
  if (typeof text !== "string") return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 2 || /^\d+$/.test(word));
}

/**
 * Tokenize text into unique meaningful lowercase tokens.
 *
 * :param text: raw string
 * :return: array of unique tokens
 */
export function tokenize(text) {
  const words = extractWords(text);
  const meaningful = words.filter((word) => !STOP_WORDS.has(word));
  const selected = meaningful.length > 0 ? meaningful : words;
  return Array.from(new Set(selected));
}

/**
 * Word-boundary token match with 4+ char prefix and conservative plural-to-singular support.
 *
 * :param fieldWords: array of normalized words from candidate item
 * :param token: normalized report token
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
 * Validate a user's lost-item report. Omits optional unknown fields instead of using null.
 *
 * :param input: { category, description, color?, dateLost?, keywords?, locationHints? }
 * :return: { ok: true, report } or { ok: false, field, reason }
 */
export function validateLostReport(input, { minDescriptionLength = 8 } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, field: "category", reason: "Lost item report details are required." };
  }

  if (typeof input.category !== "string") {
    return { ok: false, field: "category", reason: "Select a valid item category." };
  }
  const category = input.category.trim().toLowerCase();
  if (!VALID_CATEGORIES.includes(category)) {
    return {
      ok: false,
      field: "category",
      reason: `Unsupported category "${category}". Choose bags, electronics, documents, accessories, or other.`,
    };
  }

  if (typeof input.description !== "string") {
    return { ok: false, field: "description", reason: "Item description must be text." };
  }
  const description = input.description.trim();
  if (description.length < minDescriptionLength) {
    return {
      ok: false,
      field: "description",
      reason: `Describe the lost item using at least ${minDescriptionLength} characters.`,
    };
  }
  if (description.length > 500) {
    return { ok: false, field: "description", reason: "Item description must be 500 characters or fewer." };
  }

  const report = { category, description };

  if (input.color !== undefined) {
    if (typeof input.color !== "string") {
      return { ok: false, field: "color", reason: "Color must be text." };
    }
    const color = input.color.trim().toLowerCase();
    if (color.length > 40) {
      return { ok: false, field: "color", reason: "Color must be 40 characters or fewer." };
    }
    if (color.length > 0) {
      report.color = color;
    }
  }

  if (input.dateLost !== undefined) {
    if (typeof input.dateLost !== "string") {
      return { ok: false, field: "dateLost", reason: "Approximate date must be a YYYY-MM-DD string." };
    }
    const dateLost = input.dateLost.trim();
    if (dateLost.length > 0) {
      if (!isValidCalendarDate(dateLost)) {
        return { ok: false, field: "dateLost", reason: "Enter a valid calendar date (YYYY-MM-DD)." };
      }
      report.dateLost = dateLost;
    }
  }

  if (input.keywords !== undefined) {
    if (!Array.isArray(input.keywords) || input.keywords.length > 10) {
      return { ok: false, field: "keywords", reason: "Keywords must be an array of at most 10 strings." };
    }
    const cleanKeywords = [];
    for (const kw of input.keywords) {
      if (typeof kw !== "string" || kw.trim().length > 40) {
        return { ok: false, field: "keywords", reason: "Each keyword must be text of 40 characters or fewer." };
      }
      if (kw.trim()) cleanKeywords.push(kw.trim());
    }
    if (cleanKeywords.length > 0) {
      report.keywords = cleanKeywords;
    }
  }

  if (input.locationHints !== undefined) {
    if (!Array.isArray(input.locationHints) || input.locationHints.length > 6) {
      return { ok: false, field: "locationHints", reason: "Location hints must be an array of at most 6 strings." };
    }
    const cleanHints = [];
    for (const hint of input.locationHints) {
      if (typeof hint !== "string" || hint.trim().length > 80) {
        return { ok: false, field: "locationHints", reason: "Each location hint must be text of 80 characters or fewer." };
      }
      if (hint.trim()) cleanHints.push(hint.trim());
    }
    if (cleanHints.length > 0) {
      report.locationHints = cleanHints;
    }
  }

  return { ok: true, report };
}

/**
 * Validate a partner-supplied claim URL against the originating partner's configured origin.
 * Never accepts arbitrary external origins, javascript:, or malformed URLs.
 *
 * :param rawUrl: untrusted claim URL from a partner response
 * :param partner: canonical partner record from PARTNERS
 * :param itemRef: item reference code for canonical fallback
 * :return: { claimUrl, usedFallback }
 */
export function resolveSafeClaimUrl(rawUrl, partner, itemRef) {
  const canonicalFallback = `${partner.claimBaseUrl}?ref=${encodeURIComponent(itemRef)}`;
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { claimUrl: canonicalFallback, usedFallback: true };
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin === partner.origin) {
      return { claimUrl: parsed.href, usedFallback: false };
    }
  } catch {
    // Fall through to canonical fallback.
  }
  return { claimUrl: canonicalFallback, usedFallback: true };
}

/**
 * Determine confidence tier from a 0–100 deterministic score (legacy threshold helper).
 *
 * :param score: integer 0–100
 * :return: "high", "medium", or "low"
 */
export function scoreToConfidence(score) {
  if (score >= 70) return "high";
  if (score >= 40) return "medium";
  return "low";
}

/**
 * Evidence-gated confidence qualification combining numerical score with
 * conflict presence and exact token coverage.
 *
 * - high:   score >= 80, zero explicit conflicts, exactMatchRatio >= 0.75
 * - medium: score >= 45 when high-confidence requirements are not satisfied
 * - low:    score < 45
 *
 * :param score: integer 0–100
 * :param signals: { hasConflicts?: boolean, exactMatchRatio?: number }
 * :return: "high", "medium", or "low"
 */
export function assessConfidence(score, signals = {}) {
  const hasConflicts = Boolean(signals.hasConflicts);
  const exactMatchRatio = typeof signals.exactMatchRatio === "number" ? signals.exactMatchRatio : 1;
  if (score >= 80 && !hasConflicts && exactMatchRatio >= 0.75) {
    return "high";
  }
  if (score >= 45) {
    return "medium";
  }
  return "low";
}

/**
 * Deterministically score a single candidate item against a validated lost-item report.
 * Always ignores any score/confidence fields supplied by an LLM or partner.
 *
 * :param report: validated report object
 * :param reportTokens: deduplicated normalized tokens from the report (denominator D)
 * :param candidate: untrusted candidate item object
 * :param partner: canonical partner record
 * :return: scored match object or null if candidate lacks required ref/title
 */
function scoreCandidate(report, reportTokens, candidate, partner) {
  if (!candidate || typeof candidate !== "object") return null;

  const rawRef = typeof candidate.itemRef === "string"
    ? candidate.itemRef
    : typeof candidate.id === "string"
      ? candidate.id
      : "";
  const itemRef = rawRef.trim();
  const title = typeof candidate.title === "string" ? candidate.title.trim() : "";
  if (!itemRef || !title) return null;

  const candCategory = typeof candidate.category === "string" ? candidate.category.trim().toLowerCase() : "";
  const candDescription = typeof candidate.description === "string"
    ? candidate.description.trim()
    : typeof candidate.publicSummary === "string"
      ? candidate.publicSummary.trim()
      : "";
  const candLocation = typeof candidate.location === "string"
    ? candidate.location.trim()
    : typeof candidate.foundZone === "string"
      ? candidate.foundZone.trim()
      : "";
  const candColor = typeof candidate.color === "string" ? candidate.color.trim().toLowerCase() : "";
  const candDateFound = typeof candidate.dateFound === "string"
    ? candidate.dateFound.trim()
    : typeof candidate.foundDate === "string"
      ? candidate.foundDate.trim()
      : "";
  const validDateFound = isValidCalendarDate(candDateFound) ? candDateFound : "";

  const reasons = [];
  const conflicts = [];
  const unconfirmedDetails = [];
  let totalScore = 0;

  // 1. Category (+30)
  if (report.category !== "other" && candCategory && candCategory === report.category) {
    totalScore += 30;
    reasons.push(`Exact category match (${report.category}) [+30]`);
  }

  // 2. Keyword & concept overlap (up to +40; exact=1.0, typo=0.85, synonym/concept=0.75)
  const candWords = extractWords(`${title} ${candDescription} ${candLocation} ${candCategory}`);
  const candObjectConcepts = getObjectConcepts(candWords);
  const candLocationConcepts = getLocationConcepts(extractWords(`${candLocation} ${candDescription}`));
  const candColorFamilies = getColorFamilies(extractWords(`${candColor} ${title} ${candDescription}`));

  const exactMatched = [];
  const typoMatched = [];
  const conceptMatched = [];
  const unmatchedColorTokens = [];

  if (reportTokens.length > 0) {
    let weightedMatches = 0;

    for (const token of reportTokens) {
      if (fieldMatchesToken(candWords, token)) {
        exactMatched.push(token);
        weightedMatches += 1.0;
        continue;
      }
      if (fieldMatchesTokenFuzzy(candWords, token)) {
        typoMatched.push(token);
        weightedMatches += 0.85;
        continue;
      }
      const tokenObj = getObjectConcepts([token], { allowFuzzy: true });
      const tokenLoc = getLocationConcepts([token], { allowFuzzy: true });
      const tokenCol = getColorFamilies([token], { allowFuzzy: true });
      const hasConceptOverlap =
        intersectSets(tokenObj, candObjectConcepts).length > 0 ||
        intersectSets(tokenLoc, candLocationConcepts).length > 0 ||
        intersectSets(tokenCol, candColorFamilies).length > 0;
      if (hasConceptOverlap) {
        conceptMatched.push(token);
        weightedMatches += 0.75;
      } else if (isColorWord(token) || tokenCol.size > 0) {
        unmatchedColorTokens.push(token);
      } else {
        unconfirmedDetails.push(token);
      }
    }

    if (weightedMatches > 0) {
      const kwScore = Math.min(40, Math.round((weightedMatches / reportTokens.length) * 40));
      totalScore += kwScore;
      const parts = [];
      if (exactMatched.length > 0) parts.push(`exact: ${exactMatched.join(", ")}`);
      if (typoMatched.length > 0) parts.push(`typo: ${typoMatched.join(", ")}`);
      if (conceptMatched.length > 0) parts.push(`related: ${conceptMatched.join(", ")}`);
      reasons.push(
        `Keyword & concept overlap (${parts.join("; ")}; ${exactMatched.length + typoMatched.length + conceptMatched.length}/${reportTokens.length} report tokens) [+${kwScore}]`
      );
    }
  }

  // 3. Explicit color (+15), approximate color-family (+8), or explicit conflict penalty (-5)
  const reportedColorFamiliesFromColorField = new Set();
  if (report.color) {
    const colorWords = extractWords(`${candColor} ${title} ${candDescription}`);
    const reportColorTokens = extractWords(report.color);
    const colorMatched = reportColorTokens.length > 0 && reportColorTokens.every((t) => fieldMatchesToken(colorWords, t));
    const reportColorFamilies = getColorFamilies(reportColorTokens, { allowFuzzy: true });
    for (const f of reportColorFamilies) reportedColorFamiliesFromColorField.add(f);

    if (colorMatched) {
      totalScore += 15;
      reasons.push(`Explicit color match (${report.color}) [+15]`);
    } else {
      const sharedColorFamilies = intersectSets(reportColorFamilies, candColorFamilies);
      if (sharedColorFamilies.length > 0) {
        totalScore += 8;
        reasons.push(`Approximate color-family match (${report.color} ~ ${sharedColorFamilies.join("/")}) [+8]`);
      } else if (reportColorFamilies.size > 0 && candColorFamilies.size > 0) {
        totalScore -= 5;
        const msg = `Color differs (reported ${report.color}; item appears ${[...candColorFamilies].join("/")}) [-5]`;
        reasons.push(msg);
        conflicts.push(`Color differs: reported ${report.color}, item appears ${[...candColorFamilies].join("/")}`);
      }
    }
  }

  // Secondary color conflicts mentioned inside report.description (only when candidate has explicit color info)
  if (unmatchedColorTokens.length > 0 && candColorFamilies.size > 0) {
    const secondaryConflicts = [];
    for (const colTok of unmatchedColorTokens) {
      const families = getColorFamilies([colTok], { allowFuzzy: true });
      const alreadyReported = families.size > 0 && [...families].every((f) => reportedColorFamiliesFromColorField.has(f));
      if (!alreadyReported && intersectSets(families, candColorFamilies).length === 0) {
        secondaryConflicts.push(colTok);
      }
    }
    if (secondaryConflicts.length > 0) {
      const conflictText = `Secondary color detail differs (${secondaryConflicts.join(", ")}; item appears ${[...candColorFamilies].join("/")})`;
      conflicts.push(conflictText);
      reasons.push(conflictText);
    }
  } else if (unmatchedColorTokens.length > 0 && candColorFamilies.size === 0) {
    // Missing color on candidate is unconfirmed, not a conflict
    for (const colTok of unmatchedColorTokens) {
      unconfirmedDetails.push(colTok);
    }
  }

  if (unconfirmedDetails.length > 0) {
    reasons.push(`Unconfirmed details not listed in inventory (${unconfirmedDetails.join(", ")})`);
  }

  // 4. Date proximity (<=1d: +15, <=3d: +8, <=7d: +3, else 0)
  if (report.dateLost && validDateFound) {
    const diffDays = Math.abs((Date.parse(validDateFound) - Date.parse(report.dateLost)) / 86400000);
    if (diffDays <= 1) {
      totalScore += 15;
      reasons.push(`Found on same day or within 1 day of ${report.dateLost} [+15]`);
    } else if (diffDays <= 3) {
      totalScore += 8;
      reasons.push(`Found within 3 days of ${report.dateLost} [+8]`);
    } else if (diffDays <= 7) {
      totalScore += 3;
      reasons.push(`Found within 7 days of ${report.dateLost} [+3]`);
    }
  }

  const boundedScore = Math.max(0, Math.min(100, totalScore));
  if (reasons.length === 0) {
    reasons.push("No direct attribute overlap with current report criteria [+0]");
  }

  const exactMatchRatio = reportTokens.length > 0 ? exactMatched.length / reportTokens.length : 0;
  const totalOverlapRatio =
    reportTokens.length > 0
      ? (exactMatched.length + typoMatched.length + conceptMatched.length) / reportTokens.length
      : 0;

  let matchType = "weak_partial";
  if (conflicts.length > 0) {
    matchType = "plausible_with_conflicts";
  } else if (reportTokens.length > 0 && exactMatched.length === reportTokens.length) {
    matchType = "exact";
  } else if (totalOverlapRatio >= 0.5) {
    matchType = "strong_partial";
  }

  const confidence = assessConfidence(boundedScore, {
    hasConflicts: conflicts.length > 0,
    exactMatchRatio,
  });

  const { claimUrl, usedFallback } = resolveSafeClaimUrl(candidate.claimUrl, partner, itemRef);

  const ranked = {
    score: boundedScore,
    confidence,
    matchType,
    partnerId: partner.id,
    partnerName: partner.name,
    itemRef,
    title,
    matchReasons: reasons,
    claimUrl,
    claimUrlFallbackUsed: usedFallback,
  };
  if (conflicts.length > 0) ranked.conflicts = conflicts;
  if (unconfirmedDetails.length > 0) ranked.unconfirmedDetails = unconfirmedDetails;
  if (candCategory) ranked.category = candCategory;
  if (candDescription) ranked.description = candDescription;
  if (candLocation) ranked.location = candLocation;
  if (validDateFound) ranked.dateFound = validDateFound;

  return ranked;
}

/**
 * Normalize partner statuses and deterministically rank candidate matches across partners.
 *
 * :param reportInput: raw or validated lost-item report
 * :param partnerResults: array of untrusted partner result objects
 * :return: { ok: true, report, rankedMatches, partnerStatuses, rejectedPartnerIds, demoDisclaimer }
 *          or { ok: false, field, reason }
 */
export function rankMatches(reportInput, partnerResults = []) {
  const reportCheck = validateLostReport(reportInput, { minDescriptionLength: 2 });
  if (!reportCheck.ok) return reportCheck;

  if (!Array.isArray(partnerResults)) {
    return { ok: false, field: "partnerResults", reason: "Partner results must be an array." };
  }

  const report = reportCheck.report;
  const clueText = [
    report.description,
    ...(report.keywords || []),
    report.color || "",
  ].join(" ");
  if (!hasIdentifiableItemClue(clueText, report.category)) {
    return {
      ok: false,
      field: "description",
      reason:
        "Provide at least one identifiable item clue (object name, category, function, or distinguishing trait) before ranking matches. Venue, date, and vague placeholders alone are insufficient.",
    };
  }

  const reportTextParts = [
    report.description,
    ...(report.keywords || []),
    ...(report.locationHints || []),
  ];
  const reportTokens = tokenize(reportTextParts.join(" "));

  const statusByPartner = new Map();
  for (const partner of PARTNERS) {
    statusByPartner.set(partner.id, {
      partnerId: partner.id,
      partnerName: partner.name,
      websiteUrl: partner.websiteUrl,
      status: "not_contacted",
      matchCount: 0,
    });
  }

  const rejectedPartnerIds = [];
  const scoredMatches = [];

  for (const entry of partnerResults) {
    if (!entry || typeof entry !== "object") {
      rejectedPartnerIds.push("(malformed)");
      continue;
    }

    const rawId = typeof entry.partnerId === "string" ? entry.partnerId.trim().toLowerCase() : "";
    const partner = PARTNER_BY_ID.get(rawId);
    if (!partner) {
      rejectedPartnerIds.push(rawId || "(missing)");
      continue;
    }

    const rawStatus = typeof entry.status === "string" ? entry.status.trim().toLowerCase() : "";
    let status = PARTNER_STATUSES.includes(rawStatus) ? rawStatus : "error";
    const reason = typeof entry.reason === "string" && entry.reason.trim() ? entry.reason.trim() : undefined;

    const rawMatches = Array.isArray(entry.matches) ? entry.matches : [];
    const validForPartner = [];

    if (status === "matched" || status === "no_match") {
      for (const candidate of rawMatches) {
        const scored = scoreCandidate(report, reportTokens, candidate, partner);
        if (scored) {
          validForPartner.push(scored);
          scoredMatches.push(scored);
        }
      }
      status = validForPartner.length > 0 ? "matched" : "no_match";
    }

    const normalizedStatus = {
      partnerId: partner.id,
      partnerName: partner.name,
      websiteUrl: partner.websiteUrl,
      status,
      matchCount: validForPartner.length,
    };
    if (reason) {
      normalizedStatus.reason = reason;
    } else if (!PARTNER_STATUSES.includes(rawStatus)) {
      normalizedStatus.reason = `Unrecognized partner status "${rawStatus || "(empty)"}".`;
    }

    statusByPartner.set(partner.id, normalizedStatus);
  }

  // Deterministic tie-breaking:
  // 1. score desc  2. dateFound desc  3. partnerId asc  4. itemRef asc
  scoredMatches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const dateA = a.dateFound || "";
    const dateB = b.dateFound || "";
    if (dateB !== dateA) return dateB.localeCompare(dateA);
    if (a.partnerId !== b.partnerId) return a.partnerId.localeCompare(b.partnerId);
    return a.itemRef.localeCompare(b.itemRef);
  });

  const rankedMatches = scoredMatches.map((match, index) => ({
    rank: index + 1,
    ...match,
  }));

  let needsClarification = false;
  let clarificationHint;
  if (rankedMatches.length === 0) {
    needsClarification = true;
    clarificationHint =
      "No matching items were found. Ask the visitor for alternative item keywords, category, primary color, or approximate area.";
  } else {
    const top = rankedMatches[0];
    const hasConflicts = Array.isArray(top.conflicts) && top.conflicts.length > 0;
    const hasUnconfirmed = Array.isArray(top.unconfirmedDetails) && top.unconfirmedDetails.length > 0;
    const hasCloseCompetitor = rankedMatches.length >= 2 && top.score - rankedMatches[1].score <= 10;

    if (hasConflicts) {
      needsClarification = true;
      const detailNote = hasUnconfirmed
        ? ` Unconfirmed details: ${top.unconfirmedDetails.join(", ")}.`
        : "";
      clarificationHint = `Possible match has conflicting details (${top.conflicts.join("; ")}).${detailNote} Ask the visitor to verify these details or share another exterior feature.`;
    } else if (hasCloseCompetitor) {
      needsClarification = true;
      clarificationHint =
        "Multiple plausible matches scored closely. Ask the visitor for one or two distinguishing exterior clues (color, case, or area) to narrow them down.";
    } else if (hasUnconfirmed) {
      needsClarification = true;
      clarificationHint = `Some distinguishing details are not listed in the inventory (${top.unconfirmedDetails.join(", ")}). Ask the visitor to confirm color, material, or approximate area.`;
    } else if (top.confidence !== "high") {
      needsClarification = true;
      clarificationHint =
        "Top match is a possible match rather than a high-confidence match. Ask the visitor for corroborating details such as color, approximate date, or last-seen area.";
    }
  }

  const output = {
    ok: true,
    report,
    reportTokenCount: reportTokens.length,
    rankedMatches,
    partnerStatuses: PARTNERS.map((p) => statusByPartner.get(p.id)),
    rejectedPartnerIds,
    needsClarification,
    demoDisclaimer:
      "Fictional demonstration results only. LostLink does not verify ownership; open the originating partner website to complete a simulated demo claim.",
  };
  if (clarificationHint) {
    output.clarificationHint = clarificationHint;
  }
  return output;
}

/**
 * In-memory Coordinator state store for the current browser tab.
 */
export class CoordinatorStore {
  constructor() {
    this.activeReport = null;
    this.lastRankedResult = null;
    this.reportSequence = 1;
  }

  /**
   * Validate and store a lost-item report in tab memory.
   *
   * :param input: raw report object
   * :return: { ok: true, report } or { ok: false, field, reason }
   */
  saveLostReport(input) {
    const check = validateLostReport(input);
    if (!check.ok) return check;

    const report = {
      reportId: `LL-RPT-${String(this.reportSequence).padStart(4, "0")}`,
      ...check.report,
      savedAt: new Date().toISOString().slice(0, 10),
      isSimulatedDemo: true,
    };
    this.reportSequence += 1;
    this.activeReport = report;
    return { ok: true, report: { ...report } };
  }

  /**
   * Clear active report and last ranked snapshot for a fresh conversation session.
   */
  clearSessionState() {
    this.activeReport = null;
    this.lastRankedResult = null;
  }

  /**
   * Run deterministic ranking and retain the latest ranked snapshot in tab memory.
   *
   * :param reportInput: lost-item report
   * :param partnerResults: partner outcome entries
   * :return: rankMatches result
   */
  rankPartnerResults(reportInput, partnerResults) {
    const result = rankMatches(reportInput, partnerResults);
    if (result.ok) {
      this.lastRankedResult = result;
    }
    return result;
  }
}
