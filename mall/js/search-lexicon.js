/**
 * Lightweight, self-contained Lost & Found concept, synonym, color-family, and
 * location lexicon for Westgate Galleria Mall (Demo). Pure ES module with zero external
 * dependencies so each static site remains independently deployable on its own origin.
 */

export const GENERIC_STOP_WORDS = new Set([
  "a", "an", "the", "in", "at", "on", "of", "to", "for", "with", "my",
  "near", "by", "from", "and", "or", "is", "it", "was", "lost", "found",
  "left", "misplaced", "item", "thing", "object", "something", "belonging",
  "belongings", "stuff", "use", "used", "using",
]);

/**
 * Curated core object concept families for lost-and-found discovery.
 * Matching a concept group enables synonym and function-based recall without
 * admitting unrelated items.
 */
export const OBJECT_CONCEPTS = Object.freeze({
  wallet: ["wallet", "wallets", "billfold", "bifold", "cardholder", "purse", "pocketbook"],
  eyewear: ["eyeglasses", "glasses", "specs", "spectacles", "frames", "eyewear", "bifocals", "readers", "reading", "sunglasses", "prescription"],
  headphones: ["headphones", "headphone", "headset", "cans", "earmuffs", "over", "audio", "music"],
  earbuds: ["earbuds", "earbud", "earphones", "earphone", "airpods", "buds", "audio", "music"],
  backpack: ["backpack", "backpacks", "rucksack", "knapsack", "daypack", "bookbag", "pack"],
  tote: ["tote", "totes", "handbag", "carryall", "beachbag", "shopper", "satchel"],
  messenger_bag: ["messenger", "briefcase", "satchel", "shoulder", "commuter", "crossbody", "workbag", "carryall"],
  bag_general: ["bag", "bags", "luggage", "carry"],
  laptop: ["laptop", "laptops", "notebook", "computer", "macbook", "ultrabook", "chromebook", "pc", "sleeve"],
  tablet: ["tablet", "tablets", "ereader", "reader", "kindle", "ebook", "ipad"],
  charger: ["charger", "chargers", "charge", "charging", "adapter", "adapters", "cable", "cables", "cord", "cords", "plug", "brick", "power", "usb", "battery", "powerbank"],
  powerbank: ["powerbank", "power", "bank", "battery", "charger", "mah", "recharge", "charge", "usb"],
  watch: ["wristwatch", "watch", "watches", "timepiece", "chronograph", "dial"],
  scarf: ["scarf", "scarves", "shawl", "wrap", "neckerchief", "stole", "muffler"],
  umbrella: ["umbrella", "umbrellas", "brolly", "parasol", "rain", "windproof", "canopy"],
  keys: ["key", "keys", "keyring", "keychain", "keyfob", "fob", "pouch", "keycase"],
  document_folio: ["folio", "portfolio", "binder", "binders", "folder", "folders", "organizer", "organiser", "notepad", "notepads", "document", "documents", "boarding", "itinerary", "paperwork", "handouts", "notes", "warranty"],
});

/**
 * Approximate color families for near-color matching and explicit conflict detection.
 */
export const COLOR_FAMILIES = Object.freeze({
  black: ["black", "charcoal", "ebony", "jet", "obsidian", "onyx", "dark"],
  blue: ["blue", "navy", "indigo", "cobalt", "midnight", "royal", "teal", "turquoise", "cyan"],
  green: ["green", "olive", "forest", "sage", "khaki", "emerald", "moss", "teal"],
  brown: ["brown", "amber", "tan", "cognac", "walnut", "espresso", "chestnut", "tortoiseshell", "bronze", "camel"],
  white: ["white", "cream", "ivory", "beige", "pearl", "ecru"],
  grey: ["grey", "gray", "silver", "slate", "heather", "metallic", "pewter", "ash"],
  gold: ["gold", "golden", "brass", "champagne", "yellow", "canary", "lemon"],
  red: ["red", "crimson", "burgundy", "maroon", "scarlet", "wine", "coral", "pink"],
  purple: ["purple", "violet", "lavender", "plum"],
  orange: ["orange", "rust", "terracotta"],
});

/**
 * Approximate venue/area concept families for location-hint matching.
 */
export const LOCATION_CONCEPTS = Object.freeze({
  airport_terminal: ["terminal", "gate", "concourse", "security", "baggage", "carousel", "lounge", "immigration", "rail"],
  hotel_lobby: ["lobby", "reception", "concierge", "foyer", "entrance"],
  hotel_rooms: ["room", "rooms", "floor", "housekeeping", "bedside"],
  hotel_dining: ["restaurant", "bistro", "dining", "terrace", "cafe", "breakfast", "dinner"],
  hotel_pool: ["pool", "poolside", "swimming", "rooftop", "cabana", "deck"],
  hotel_conference: ["conference", "meeting", "ballroom", "boardroom", "harbourview", "mezzanine", "suites"],
  taxi_cabin: ["backseat", "rear", "seat", "footwell", "cushion", "cushions", "pocket", "trunk", "boot"],
  taxi_corridors: ["corridor", "express", "downtown", "financial", "loop", "station", "rail", "rank", "harborfront", "civic", "center", "midtown", "zone", "route", "depot", "dispatch"],
  mall_dining: ["food", "court", "mezzanine", "cafe", "seating", "dining", "tables"],
  mall_cinema: ["cinema", "theater", "theatre", "movie", "ticket", "concourse", "auditorium", "auditoriums", "lobby"],
  mall_parking: ["parking", "deck", "garage", "elevator", "vestibule", "level", "p2"],
  mall_atrium: ["atrium", "escalator", "landing", "fountain", "corridor", "retail", "bench", "guest", "services", "counter", "walkways"],
});

function buildReverseIndex(groups) {
  const index = new Map();
  for (const [conceptId, terms] of Object.entries(groups)) {
    for (const term of terms) {
      if (!index.has(term)) index.set(term, new Set());
      index.get(term).add(conceptId);
    }
  }
  return index;
}

const OBJECT_INDEX = buildReverseIndex(OBJECT_CONCEPTS);
const COLOR_INDEX = buildReverseIndex(COLOR_FAMILIES);
const LOCATION_INDEX = buildReverseIndex(LOCATION_CONCEPTS);

/**
 * Restricted Damerau-Levenshtein (Optimal String Alignment) distance with early exit.
 * Handles insertions, deletions, substitutions, and adjacent transpositions.
 *
 * :param a: normalized lowercase string
 * :param b: normalized lowercase string
 * :param maxDist: maximum distance to compute (default 1)
 * :return: integer distance, or maxDist + 1 when distance exceeds maxDist
 */
export function damerauLevenshtein(a, b, maxDist = 1) {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;

  const dp = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lenB; j += 1) dp[0][j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lenB; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[lenA][lenB];
}

/**
 * Conservative bounded fuzzy word matcher:
 * - Words of length <= 4: never fuzzy-matched.
 * - Tokens containing digits: strictly exact (never fuzzy-matched).
 * - Words of length >= 5: max restricted Damerau-Levenshtein distance 1, same first character.
 *
 * :param queryWord: normalized lowercase query token
 * :param targetWord: normalized lowercase target token
 * :return: true if words match within conservative typo bounds (and are not identical)
 */
export function isFuzzyWordMatch(queryWord, targetWord) {
  if (!queryWord || !targetWord || queryWord === targetWord) return false;
  if (queryWord.length < 5 || targetWord.length < 5) return false;
  if (/\d/.test(queryWord) || /\d/.test(targetWord)) return false;
  if (queryWord[0] !== targetWord[0]) return false;
  return damerauLevenshtein(queryWord, targetWord, 1) === 1;
}

/**
 * Normalize a single token to check singular candidates conservatively.
 */
function tokenVariants(token) {
  const variants = [token];
  if (token.length >= 5 && token.endsWith("es")) {
    variants.push(token.slice(0, -2), token.slice(0, -1));
  } else if (token.length >= 5 && token.endsWith("s") && !token.endsWith("ss")) {
    variants.push(token.slice(0, -1));
  }
  return variants;
}

function lookupConcepts(words, reverseIndex, { allowFuzzy = false, skipFuzzyIfExactInColor = false } = {}) {
  const found = new Set();
  for (const word of words) {
    let matchedExact = false;
    for (const variant of tokenVariants(word)) {
      const ids = reverseIndex.get(variant);
      if (ids) {
        matchedExact = true;
        for (const id of ids) found.add(id);
      }
    }
    if (!matchedExact && allowFuzzy) {
      if (skipFuzzyIfExactInColor && COLOR_INDEX.has(word)) {
        continue;
      }
      for (const [term, ids] of reverseIndex.entries()) {
        if (isFuzzyWordMatch(word, term)) {
          for (const id of ids) found.add(id);
        }
      }
    }
  }
  return found;
}

export function getObjectConcepts(words, options = {}) {
  return lookupConcepts(words, OBJECT_INDEX, { allowFuzzy: Boolean(options.allowFuzzy), skipFuzzyIfExactInColor: true });
}

export function getColorFamilies(words, options = {}) {
  return lookupConcepts(words, COLOR_INDEX, { allowFuzzy: Boolean(options.allowFuzzy), skipFuzzyIfExactInColor: true });
}

export function getLocationConcepts(words, options = {}) {
  return lookupConcepts(words, LOCATION_INDEX, { allowFuzzy: Boolean(options.allowFuzzy), skipFuzzyIfExactInColor: true });
}

export function isColorWord(token) {
  return COLOR_INDEX.has(token);
}

export function intersectSets(a, b) {
  const out = [];
  for (const val of a) {
    if (b.has(val)) out.push(val);
  }
  return out;
}

const CONTEXT_ONLY_WORDS = new Set([
  "airport", "hotel", "taxi", "taxis", "cab", "cabs", "mall", "malls", "harborview", "skyline", "metrocab", "coop", "westgate", "galleria",
  "shopping", "shop", "shops", "store", "stores",
  "desk", "place", "location", "somewhere", "anywhere", "here", "there",
  "today", "yesterday", "tomorrow", "week", "last", "ago", "morning", "afternoon",
  "evening", "night", "day", "days", "recent", "recently", "earlier", "just", "now",
  "month", "year",
  "travelling", "traveling", "travel", "trip", "flight", "stay", "staying", "visit",
  "visiting", "ride", "riding", "commute", "commuting", "driver", "fare",
  "remember", "cannot", "can", "cant", "dont", "don", "not", "sure",
  "know", "think", "seem", "seems", "might", "maybe", "probably", "exactly", "where",
  "what", "when", "all", "details", "detail", "info", "information", "help", "find",
  "search", "check", "look", "looking", "please", "have", "had", "been", "while",
  "during", "about", "around", "between", "after", "before", "very", "really", "also",
  "still", "already", "someone", "anyone", "nothing", "anything", "everything", "mine",
  "ours", "yours", "this", "that", "these", "those", "went", "came", "got", "put",
  "dropped", "forgot", "forgotten", "missing",
]);

const SPECIFIC_ITEM_CATEGORIES = new Set(["bags", "electronics", "documents", "accessories"]);

/**
 * Determine whether a query or description contains at least one identifiable item clue
 * (object name, specific category, function, synonym, typo-tolerant item term, or
 * distinguishing trait) rather than only venue, date, travel/shopping context, or vague placeholders.
 *
 * :param text: free-text query or description
 * :param category: optional category slug
 * :return: true when an identifiable item clue is present
 */
export function hasIdentifiableItemClue(text = "", category = "") {
  const cleanCategory = typeof category === "string" ? category.trim().toLowerCase() : "";
  if (SPECIFIC_ITEM_CATEGORIES.has(cleanCategory)) {
    return true;
  }
  if (typeof text !== "string" || !text.trim()) {
    return false;
  }
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 2 && !/^\d+$/.test(word));

  return words.some((word) => !GENERIC_STOP_WORDS.has(word) && !CONTEXT_ONLY_WORDS.has(word));
}
