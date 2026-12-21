/* script_finance.js — Finances: the deterministic currency guards that keep that
   section of the Letter of Records honest, plus the Identity-fact guard which rides
   along here since it reuses the same grounding helper.

   This used to also contain Holdings (property: land/houses/shops). Holdings has
   now been split out into its own file, script_holding.js, for the same reason
   Inventory/Equip Box and Timeline/Scheduled Events were split out earlier
   (script_inventory_equip.js, script_tase.js): so each section can be read and
   edited independently. Depends on globals from index.html's inline Section 1
   (load that file first); load order relative to script_chatroom.js,
   script_inventory_equip.js, script_tase.js, script_holding.js, and script_saal.js
   doesn't matter — all share one global scope.

   The data model/schema, merge engine, panel rendering, pre-send claim checks, and the
   Relationships short-label helper all live in script_chatroom.js, which calls
   guardCurrencyDecreases, guardCurrencyIncreases, and guardIdentityChanges (all defined
   here) from its own schema/migration/merge-pipeline code. guardCurrencyIncreases now
   takes a 4th argument, playerText — see its own comment for why.

   Cross-file dependencies worth flagging:
     - CURRENCY_NAME_RE, FINANCE_CATEGORY_RE, and extractNumbersNearKey (all defined
       below) are called from script_inventory_equip.js's Inventory guards, so a
       currency-looking kv stat that ended up outside the Finance category is still
       recognized the same way there.
     - subsetSumMatches and splitItemEntry, both defined in script_inventory_equip.js,
       are called from this file (subsetSumMatches by guardCurrencyDecreases/
       guardCurrencyIncreases; splitItemEntry by inventoryDecreasedThisTurn, which the
       sell/trade-for-money path in guardCurrencyIncreases uses). Both calls go through
       a small safe-wrapper (safeSubsetSumMatches / safeSplitItemEntry below) that
       degrades gracefully instead of throwing if script_inventory_equip.js isn't
       loaded for some reason.
     - script_holding.js's guardHoldingsAcquisition (via holdingAffordabilityIssue)
       calls straight into FINANCE_CATEGORY_RE, CURRENCY_NAME_RE, and keyMatchRegex,
       all defined below — a Holdings purchase has to check out against Finances, so
       Holdings leans on this file the same way this file leans on
       script_inventory_equip.js. Safe either direction since all files share one
       global scope and are loaded together.

   Inventory and Equip Box live in script_inventory_equip.js. Holdings lives in
   script_holding.js.

   ---- TABLE OF CONTENTS (sections appear in this order below) ----
     1. CONSTANTS & CURRENCY-DETECTION PATTERNS
        Currency word list, Finance/Inventory category matchers, and the shared
        negation/intent word list + gap-word builders used by the confirmation
        regexes further down.
     2. IDENTITY GUARD
        guardIdentityChanges + normalizeForGrounding. Lives here (not its own file)
        because it reuses the same grounding helper as the currency guards.
     3. KEY MATCHING, NORMALIZATION & TEXT HELPERS
        keyFlexibleSrc, normalizeCurrencyKey, keyMatchRegex, stripQuotedSpeech, and
        the safe wrappers around script_inventory_equip.js's subsetSumMatches/
        splitItemEntry.
     4. CONFIRMATION REGEX BUILDERS
        DECREASE_VERB_SRC / TRADE_ITEM_VERB_SRC and the decreaseConfirmRegexForKey /
        increaseConfirmRegexForKey builders, plus inventoryDecreasedThisTurn (the
        trade/sell path's Inventory-side check).
     5. GROUNDING LOOKUP HELPERS
        findCurrencyOldValue, knownCurrencyKeyNames, extractNumbersNearKey — read
        the panel/log to find a currency's current value and the numbers grounding
        a proposed change.
     6. POST-RESPONSE GUARDS
        guardCurrencyDecreases, guardCurrencyRenameBypass, guardCurrencyIncreases —
        the guards script_chatroom.js calls after each story reply to keep Finances
        honest.
     7. PRE-SEND CLAIM CHECK
        checkCurrencyClaimManual — the sole pre-send currency check, moved here from
        script_letter_of_records.js so both halves of currency policing (the
        pre-send check and the post-response guards) live in one file.
        checkClaimAgainstRecords in script_letter_of_records.js calls straight into
        it (global scope, so load order doesn't matter). Fully manual/regex-based —
        no AI extraction or model call involved. See FIX(24) below.
     8. LORE SEEDING
        seedFinancesFromLore, extractLoreFinanceAmounts, updateFinancesFromLoreEdit —
        one-time and mid-story lore-driven Finances updates.

   Order is for readability only — every top-level binding is a function
   declaration or a plain const assigned at load time, so nothing above is
   order-sensitive at runtime.

   ---- CHANGE LOG (this pass) — every fix tagged FIX(n) inline below ----
   FIX(1)  DECREASE_VERB_SRC now carries the same idiom exclusions the old, unused
           SPEND_TRIGGER_RE had ("pay attention/respects/homage/tribute/no mind",
           "spend + time-word") — the regex that actually runs never had these before.
   FIX(2)  Gap words between "I" and the verb, and between the verb and the number,
           now also exclude intent/conditional/future words (want to, would, should,
           could, might, plan to, going to, ...) so "I want to pay 100 gold" no longer
           confirms a completed spend.
   FIX(3)  Negation word list now also covers couldn't/shouldn't/mightn't/wasn't/isn't
           (previously only had can't/won't/wouldn't/don't/didn't — "couldn't" was
           missing entirely).
   FIX(4)  Trade/exchange/swap/sell are pulled OUT of the decrease-verb bucket
           entirely (trading was never really "money going down," it's an item
           being converted into money — a currency INCREASE) and moved into a
           dedicated increase-only path (TRADE_ITEM_VERB_SRC / increaseConfirmRegexForKey)
           that additionally requires an actual Inventory decrease in the SAME turn
           (inventoryDecreasedThisTurn) before it will confirm the gain. Give/hand
           over/donate/repay/pay/spend/buy/purchase/invest/convert stay in the
           ordinary decrease bucket, completely separate from trade/swap/sell, per
           request — they never share a code path or a regex.
   FIX(5)  Player-authored quoted speech (inside "...") is stripped out of the text
           before either confirmation regex runs, so a player quoting an NPC or a lie
           ('I say "I already paid you 100 gold!" — but that was a lie') can no longer
           masquerade as the player's own real confirmation.
   FIX(6)  Currency detection is no longer purely per-turn/per-category: before
           scanning a turn's proposed update, we now also build a set of currency key
           names that ALREADY exist under a Finance-style category anywhere on the
           panel. A kv key matching one of those known names is treated as currency
           even if this turn's update proposes it under a differently-named category —
           closes the "rename the category to dodge the guard" gap for currencies that
           already exist. (A wholly invented currency's very first appearance outside
           a Finance-style category is still a real, documented limitation — no fixed
           list or existing-name check can catch a name that's never been seen before.)
   FIX(7)  A brand-new currency key (never tracked before) that starts at a NEGATIVE
           value used to skip both guards entirely (too new for the decrease guard,
           not technically bigger than 0 so not an "increase" either). Now
           guardCurrencyDecreases explicitly grounds a negative first appearance too.
   FIX(8)  New guardCurrencyRenameBypass: if a currency-looking key appears for the
           first time this turn while a differently-spelled (but clearly the same,
           once normalized) currency key already exists on the sheet, the new key is
           blocked unless the change is actually grounded — mirrors the protection
           Inventory already has (guardInventoryRenameBypass) that Finance never had.
   FIX(9)  DECREASE_NUMBER_SRC now also accepts spelled-out numbers ("one hundred
           gold"), not only digits.
   FIX(10) (Applied in script_chatroom.js, see that file) — the normal per-turn
           updatePanel() path used to check ONLY the single last player message for a
           spend confirmation, even though the grounding window spans 10 messages.
           It now checks every player message in that same window.
   FIX(11) extractNumbersNearKey's grounding window widened from ±25 to ±45
           characters — 25 was clipping legitimate, slightly wordier price phrasing.
   FIX(12) The old SPEND_TRIGGER_RE / SPEND_GAP_SRC dead code (never called from
           anywhere) has been removed outright rather than left as a misleading,
           unused "global switch" — the negation-word logic it pioneered now lives in
           one shared, actually-used constant (NEGATION_WORDS_SRC) instead.
   FIX(13) subsetSumMatches and splitItemEntry (both defined in
           script_inventory_equip.js) are now called through safe wrappers that fall
           back to a simpler equivalent instead of throwing if that file isn't loaded.
   FIX(14) decreaseConfirmRegexForKey / increaseConfirmRegexForKey now anchor the verb
           group with explicit \b boundaries instead of relying on an adjacent \s* to
           imply one.
   FIX(15-18) (superseded) Earlier iterations of the pre-send check (checkCurrencyClaim /
           checkCurrencyClaimFromAI and their sub-checkers: Completeness, ZeroBalance,
           InflatedPossession, checkUntrackedCurrencyClaim) added completeness, untracked-
           currency, inflated-possession, and zero-balance handling one piece at a time.
           That whole AI-assisted path has since been replaced outright by
           checkCurrencyClaimManual (Section 7, FIX(24)) and removed from the file — it's
           no longer called from anywhere, so it's gone rather than kept as dead reference
           code.
   FIX(19) "wallet" and "purse" removed outright from CURRENCY_WORDS_SRC (and "wallet" from
           FINANCE_CATEGORY_RE) per request. Also removes a standing asymmetry bug: "purse" was
           listed as a currency WORD but was never in FINANCE_CATEGORY_RE, so a category
           literally titled "Purse" was never recognized as Finance at all.
   FIX(25) Step 5's intent/conditional override (isIntentOnlySpendClaim, Section 7) generalized
           from a hand-picked list of modal/negation words to a full structural check: ANY
           helping/auxiliary verb — have/has/had, am/is/are/was/were/be/been/being, do/does/did —
           in either its affirmative or negated/contracted form, now counts as governing the spend
           verb after it, same as the modals it already covered. "I have paid 100 gold", "I have
           paying", "I am paying 100 gold", "I haven't spending 100" now all pass Step 6 the same
           way "I will pay 100 gold" already did, instead of needing each new helping-verb +
           spend-verb combination added by hand one at a time. CONTRACTION_LL_RE (only caught
           'll) is broadened to CONTRACTION_RE (also 've/'d/'m/'re) for the same reason. Accepted
           trade-off: a present-perfect over-claim like "I have paid you 100000 gold" — technically
           a completed action — now also passes unchecked, in exchange for not chasing an unbounded
           list of helping-verb combinations by hand. See Section 7's Step 5 comment for details.
   FIX(24) currencyClaimManualRunCheck (Section 7) no longer treats "no recognized spend verb"
           as one single case. New GENERAL_VERB_RE distinguishes a bare amount+currency fragment
           with NO verb of any kind ("I 100 ryo", "100 ryo to him", "him 100 ryo", "ryo to him",
           "100 to him" — still blocked as an incomplete claim) from a quantity+currency mention
           sitting next to a real, ordinary NON-spend verb ("he found 100 ryo on the ground") —
           the latter is plain narration, not a transaction claim, and now passes instead of
           being wrongly blocked as "missing a verb."
   FIX(23) Editing World Lore mid-story (after the first story turn) silently never touched
           Finances at all — seedFinancesFromLore only ever ran once, gated on !hadStory at the
           index.html call site, and nothing filled that gap for a later edit. New
           updateFinancesFromLoreEdit (Section 8) now runs on every mid-story lore save instead:
           a currency amount that's new or increased in the lore text gets ADDED on top of the
           current balance (never overwritten), tracked via a new world.financeLoreSnapshot field
           so re-saving unchanged lore can't re-add the same amount twice.
   FIX(20) FINANCE_CATEGORY_RE, INVENTORY_CATEGORY_RE, and IDENTITY_CAT_RE were all bare
           "^prefix" regexes with nothing anchoring where the prefix ends — "Bankside Quests"
           matched FINANCE_CATEGORY_RE and "Geared Up" matched INVENTORY_CATEGORY_RE just
           because they started with the same letters as "bank"/"gear". Every alternative now
           ends in \w* (or is a fixed whole word) plus a trailing \b, so the match has to
           consume a real word, not just a shared prefix of a longer, unrelated one.
   FIX(SPLIT) Holdings (guardHoldingsAcquisition, seedHoldingsFromLore, and their
           HOLDING_ACQUIRE_VERB_RE / HOLDING_PROPERTY_NOUN_RE / holdingAffordabilityIssue /
           closestNumberNearKey helpers) moved out into script_holding.js. Nothing about
           Finances' own behavior changed — this is a file-organization split only.
   ################################################################################ */


// ##############################################################################
// SECTION 1 — CONSTANTS & CURRENCY-DETECTION PATTERNS
// Currency word list, Finance/Inventory category matchers, and the shared
// negation/intent word list + gap-word builders used by the confirmation
// regexes in Section 4.
// ##############################################################################

// ================= FINANCES — CURRENCY GUARDS =================
// Currency can only move if the player's own message (decreases) or the recent log
// (increases) actually grounds the change — spend-confirmation detection, per-key
// matching, and the up/down guards themselves. (The Identity guard sits in the middle
// of this block since it reuses the same grounding helper — see the note below.)

// FIX(19): "wallet" and "purse" removed outright (both from the word list and the category
// regex below) per request — neither container word is a currency amount itself, and "purse"
// in particular was an asymmetry bug (listed as a currency word but never recognized as a
// Finance category name — see FIX(20)'s changelog entry). Dropping both sidesteps that
// asymmetry entirely instead of patching it.
const CURRENCY_WORDS_SRC = 'gold|money|cash|coin|coins|currency|credit|credits|gil|ryo|dollars?|yen|yuan|pounds?|euros?|roubles?|rubles?|silver|iron|funds|gem|gems|token|tokens|points?|chips?|bits?|rupees?|zenny|zeni|bells?|shekels?|drachma|denarii|florins?|coppers?|bronze|platinum|diamonds?|crystals?|shards?|marks?|crowns?';
const CURRENCY_NAME_RE = new RegExp('\\b(?:' + CURRENCY_WORDS_SRC + ')\\b', 'i');
// A story can invent ANY currency name ("Belruit", "Trade Bars", whatever fits its setting) —
// no fixed word list above can ever be exhaustive. So the real, general-purpose signal is
// the CATEGORY the stat lives in: anything tracked under a Finance/Currency/Treasury-style
// category is currency, regardless of what the individual stat is called. CURRENCY_NAME_RE
// above stays only as a fallback for a currency-looking key that ended up outside that
// category (e.g. folded into Identity or Inventory as a kv). FIX(6) below adds a second,
// stronger fallback: a key matching an ALREADY-TRACKED currency name anywhere on the sheet.
// FIX(20): every alternative is now a fully enumerated whole word (or small, explicit set of
// inflections) followed by \b, instead of a bare prefix with nothing after it. Previously
// "Bankside Quests" or "Currencylessness" matched just because they STARTED with "bank"/
// "currency" — the regex never checked where that prefix actually ended. A plain trailing \w*
// isn't a safe fix on its own either: "gear\w*" still swallows the real inflection "Geared" whole
// ("Geared Up" would still false-positive) since \w* only stops at the next non-word character.
// So each root here is spelled out to its known real forms (financ-e/es/ial, currenc-y/ies,
// econom-y/ies/ic/ics, invent-ory, gear, equip-ment, ...) rather than left open-ended.
const FINANCE_CATEGORY_RE = /^(financ(?:e|es|ial)?|currenc(?:y|ies)?|econom(?:y|ies|ic|ics)?|treasury|coffers?|bank)\b/i;
// FIX(6): matches the category Inventory items live under, so the trade/sell-for-money path
// below (inventoryDecreasedThisTurn) can find it regardless of exactly what it's named.
// FIX(20): same fix as FINANCE_CATEGORY_RE above, enumerated rather than open-ended — "Geared
// Up" and "Inventive Solutions" no longer misclassify as Inventory just because they start with
// the same letters as "gear"/"invent".
const INVENTORY_CATEGORY_RE = /^(inventory|holdings?|gear|equip(?:ment)?)\b/i;

// ---------- shared negation/intent word list (FIX(2), FIX(3), FIX(12)) ----------
// Any of these words appearing as a "gap" word between "I" and a decrease/increase verb, or
// between the verb and the number, stops that alternative from matching — both genuine
// negations (not/never/couldn't/...) AND intent/conditional/future phrasing (want to, would,
// should, might, plan to, ...), since neither describes a transaction that actually happened.
// FIX(3): added couldn't/shouldn't/mightn't/wasn't/isn't/hasn't/hadn't (previously missing —
// "I couldn't pay 100 gold" used to incorrectly confirm a spend it explicitly denied).
// FIX(2): added the intent/modal words so "I want to pay 100 gold" / "I should give him 100
// gold" / "I might spend 100 gold" no longer confirm a transaction that hasn't happened yet.
// FIX(21): "aim to pay" / "aspire to pay" were bypassing the intent guard entirely — same
// meaning as "want to"/"plan to" (already blocked) but the words themselves weren't in the
// list. Added as unambiguous future-intent verbs.
// NOT added: "maybe"/"probably"/"guess"/"mean"/"figure" — these hedge the AMOUNT or read as
// conversational filler on a real completed action ("I guess I paid too much"), not whether
// the transaction happened at all; adding them risks blocking genuine spend confirmations.
const NEGATION_WORDS_SRC = 'not|never|n\'?t|refuse\\w*|avoid\\w*|stop\\w*|quit\\w*|skip\\w*|' +
  'can\'?t|won\'?t|wouldn\'?t|don\'?t|didn\'?t|couldn\'?t|shouldn\'?t|mightn\'?t|wasn\'?t|isn\'?t|hasn\'?t|hadn\'?t|' +
  'want\\w*|wish\\w*|hop(?:e|es|ed|ing)|plan\\w*|tr(?:y|ies|ied|ying)|attempt\\w*|consider\\w*|intend\\w*|aim\\w*|aspir\\w*|' +
  'going|gonna|would|should|could|might|may|will|thinking';
// Builds a negation/intent-aware gap of up to `maxWords` words. Each intervening word must
// individually fail to be one of NEGATION_WORDS_SRC, or the whole alternative fails to match —
// same mechanism the file always used, just consolidated into one place (FIX(12)) instead of
// being duplicated inline wherever a gap was needed.
function gapSrc(maxWords){
  return '(?:\\s+(?!(?:' + NEGATION_WORDS_SRC + ')\\b)\\w+){0,' + maxWords + '}\\s*';
}
// Up to 3 words between "I" and the verb — covers "I end up paying", "I decide to purchase".
const DECREASE_I_GAP_SRC = gapSrc(3);
// Up to 6 words between the verb and the number — covers "my loan of", "him with", "him or her".
const DECREASE_VERB_TO_NUM_GAP_SRC = gapSrc(6);
// Up to 2 words between the number and the currency name — covers a scale word ("1 million
// dollars") or a small connector ("100 in gold"). No negation check needed here in practice
// (a negation this late essentially never appears between a number and its unit), left simple.
const DECREASE_NUM_TO_CUR_GAP_SRC = '(?:\\s+\\w+){0,2}\\s*';

// Deliberately does NOT include "I have (enough) money" or "I owe" — those describe
// checking a balance or taking on a future debt, not an actual completed transaction, and
// matching them was letting the background model justify decreases the player never
// actually confirmed (a merely-mentioned balance was enough to "unlock" a spend).
const TIME_WORD_RE_SRC = '(?:a\\s*few|a\\s*couple(?:\\s*of)?|several|many|\\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an|the)?\\s*(?:night|day|days|evening|evenings|hour|hours|week|weeks|month|months|moment|moments|while)';

// ##############################################################################
// SECTION 2 — IDENTITY GUARD
// guardIdentityChanges + normalizeForGrounding. Lives here (not its own file)
// because it reuses the same grounding helper as the currency guards below.
// ##############################################################################

// ---- Identity guard (lives here because it shares normalizeForGrounding() with the
// currency spend-confirmation logic above, not because it's currency itself) ----
// FIX(20): same enumerated-word fix as FINANCE_CATEGORY_RE/INVENTORY_CATEGORY_RE — a category
// like "Identityless Wanderer" (hypothetical, but the same class of bug) no longer misclassifies
// just because it starts with "identity".
const IDENTITY_CAT_RE = /^identit(?:y|ies)\b/i;
function normalizeForGrounding(s){
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function guardIdentityChanges(data, panel, recentLogText){
  if(!data || !data.categories) return data;
  const haystack = normalizeForGrounding(recentLogText);
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !catUpdate.kv || typeof catUpdate.kv !== 'object') continue;
    if(!IDENTITY_CAT_RE.test(catName)) continue;
    const existingCat = panel && panel.categories ? panel.categories[findExistingKey(panel.categories, catName) || catName] : null;
    for(const [k, v] of Object.entries(catUpdate.kv)){
      const existingRaw = existingCat && existingCat.type==='kv' ? existingCat.data[findExistingKey(existingCat.data, k) || k] : null;
      if(existingRaw == null || !String(existingRaw).trim()) continue; // was blank/new — always allowed
      if(normalizeForGrounding(existingRaw) === normalizeForGrounding(v)) continue; // no actual change
      const needle = normalizeForGrounding(v);
      if(needle && !haystack.includes(needle)){
        console.warn(`[identity guard] blocked ${catName}.${k} change ("${existingRaw}" -> "${v}") — new value doesn't appear anywhere in the recent log`);
        delete catUpdate.kv[k];
      }
    }
    if(Object.keys(catUpdate.kv).length === 0) delete catUpdate.kv;
  }
  return data;
}

// ##############################################################################
// SECTION 3 — KEY MATCHING, NORMALIZATION & TEXT HELPERS
// keyFlexibleSrc, normalizeCurrencyKey, keyMatchRegex, stripQuotedSpeech, and the
// safe wrappers around script_inventory_equip.js's subsetSumMatches/splitItemEntry.
// ##############################################################################

// Builds the "flexible" regex source for a currency key name — tolerates a missing/extra
// trailing "s" ("Dollars" on the sheet vs. player typing "100 dollar"). Shared by
// keyMatchRegex below and the stricter decrease-confirmation regex further down.
function keyFlexibleSrc(key){
  const esc = String(key || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return esc.replace(/s$/i, '') + 's?'; // "Dollars"->"Dollars?", "Gold"->"Golds?"
}
// Normalizes a currency key name for fuzzy same-currency comparison (FIX(8)): lowercase,
// strip all whitespace, drop one trailing "s". "Gold Coins" / "gold coin" / "GoldCoin" all
// normalize to the same string, so a lightly-renamed key can still be recognized as the same
// currency it used to be.
function normalizeCurrencyKey(key){
  return String(key || '').toLowerCase().replace(/\s+/g, '').replace(/s$/,'');
}
// Builds a matcher for a specific currency key name that tolerates a missing/extra trailing
// "s" and matches on a real word boundary rather than a raw substring (so "Gil" doesn't
// accidentally match inside an unrelated longer word). Cached per key since guardCurrencyDecreases
// can run this for the same key across multiple categories/turns.
const _keyMatchReCache = new Map();
function keyMatchRegex(key){
  const cacheKey = String(key || '');
  if(_keyMatchReCache.has(cacheKey)) return _keyMatchReCache.get(cacheKey);
  const re = new RegExp('\\b' + keyFlexibleSrc(key) + '\\b', 'i');
  _keyMatchReCache.set(cacheKey, re);
  return re;
}

// FIX(5): strips player-authored quoted speech before either confirmation regex runs, so a
// quoted lie or a quoted NPC line inside the PLAYER's own message ('I say "I already paid you
// 100 gold!" — but that was a lie') can't masquerade as the player's own real confirmation.
// Handles straight and curly double quotes. Not a perfect fix (a legitimately-quoted nickname
// like 'I paid the merchant "Big Joe" 100 gold' also gets its quoted span stripped — harmless
// here since "Big Joe" isn't a number or currency word) but closes the realistic abuse case.
function stripQuotedSpeech(text){
  return String(text || '').replace(/["\u201c\u201d][^"\u201c\u201d]*["\u201c\u201d]/g, ' ');
}

// FIX(13): safe wrappers around the two helpers this file borrows from
// script_inventory_equip.js. If that file isn't loaded for some reason, these degrade to a
// simpler equivalent instead of throwing and aborting the whole guard pass.
function safeSubsetSumMatches(target, numbers){
  if(typeof subsetSumMatches === 'function') return subsetSumMatches(target, numbers);
  console.warn('[money guard] subsetSumMatches unavailable (script_inventory_equip.js not loaded?) — falling back to direct-match-only grounding');
  return numbers.includes(Math.round(target));
}
function safeSplitItemEntry(raw){
  if(typeof splitItemEntry === 'function') return splitItemEntry(raw);
  // Minimal fallback: strip a leading "<qty> " if present, no status-dash parsing.
  const s = String(raw || '').trim();
  const qm = /^([\d,]+)\s+(.*)$/.exec(s);
  return { qty: qm ? parseInt(qm[1].replace(/,/g,''),10) : null, name: (qm?qm[2]:s).trim(), status: null };
}

// ##############################################################################
// SECTION 4 — CONFIRMATION REGEX BUILDERS
// DECREASE_VERB_SRC / TRADE_ITEM_VERB_SRC and the decreaseConfirmRegexForKey /
// increaseConfirmRegexForKey builders, plus inventoryDecreasedThisTurn (the
// trade/sell path's Inventory-side check).
// ##############################################################################

// ---------- stricter decrease confirmation: verb + number + THIS currency's own name ----------
// A currency can only go down if the player's own message contains all three, anchored to the
// same phrase: a recognized spend/decrease verb, an actual number, and the specific currency's
// own name (not just any generic currency word). "I paid 100" (no currency named) and "I paid
// ryo" (no number) don't confirm anything; "I paid 100 ryo" does.
//
// FIX(4): trade/exchange/swap/sell are deliberately NOT in this list anymore — see
// TRADE_ITEM_VERB_SRC / increaseConfirmRegexForKey below. This list is only ever about money
// leaving the player directly (paying, spending, buying, giving/handing away, donating,
// repaying, converting one currency into another) — never about trading an item for money,
// which is a separate, increase-only path that additionally requires an Inventory item to have
// actually gone down the same turn.
// FIX(1): "pay"/"spend" get their idiom exclusions back (previously only the dead
// SPEND_TRIGGER_RE had these — this, the regex that actually runs, never did).
const DECREASE_VERB_SRC =
  'pa(?:y|ys|id|ying)(?!\\s*(?:my\\s*)?(?:respects?|attention|homage|tribute|no\\s*mind))' + '|' +
  'bu(?:y|ys|ying|ought)' + '|' +
  'spen(?:d|ds|t|ding)(?!\\s*' + TIME_WORD_RE_SRC + ')' + '|' +
  'purchas(?:e|es|ed|ing)' + '|' +
  'invest(?:s|ed|ing)?' + '|' +
  'repa(?:y|ys|id|ying)' + '|' +
  'donat(?:e|es|ed|ing)' + '|' +
  '(?:gi(?:ve|ves|ving)|gave|given)' + '|' +
  'hand(?:s|ed|ing)?\\s*(?:it\\s*|them\\s*)?over' + '|' +
  'convert(?:s|ed|ing)?';

// FIX(4): the trade/sell-item-for-money bucket, kept in its own separate constant/regex/
// function so it never shares a code path with DECREASE_VERB_SRC above. This is only ever
// used to confirm a currency INCREASE, and only once inventoryDecreasedThisTurn also holds —
// i.e. "I swap my dagger for 100 gold" only counts once an actual Inventory item is leaving
// the sheet this same turn, not just because the word "swap" and a number/currency co-occur.
const TRADE_ITEM_VERB_SRC =
  'sell(?:s|ing)?|sold' + '|' +
  'trad(?:e|es|ed|ing)' + '|' +
  'exchang(?:e|es|ed|ing)' + '|' +
  'swap(?:s|ped|ping)?';

// FIX(9): also accepts spelled-out numbers ("one hundred", "twelve thousand") — this is only
// ever used to detect THAT a number-like phrase is present, never to parse its value (the
// actual value comes from the model's proposed kv), so a rough word-number list is enough.
const NUMBER_WORD_SRC = '(?:(?:a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)[\\s-]*)+';
const DECREASE_NUMBER_SRC = '(?:[\\d,]+(?:\\.\\d+)?|' + NUMBER_WORD_SRC + ')';

const _decreaseConfirmReCache = new Map();
// FIX(14): verb group now explicitly \b-bounded on both sides instead of relying on an
// adjacent \s* to imply a boundary.
function decreaseConfirmRegexForKey(key){
  const cacheKey = String(key || '');
  if(_decreaseConfirmReCache.has(cacheKey)) return _decreaseConfirmReCache.get(cacheKey);
  const re = new RegExp(
    // FIX(22): "ll" dropped from this optional suffix — it was silently swallowing the "'ll" in
    // "I'll pay 50 gold", so the future-tense marker never actually appeared as its own word for
    // the negation/intent-aware gap right after to catch. Without "ll" here, "I'll ..." simply
    // fails to match this confirm-regex at all (same as "I won't ..." already does), so a stated
    // future promise can never ground/confirm a currency decrease. Spelled-out "I will pay ..."
    // was always caught correctly since "will" is its own word inside NEGATION_WORDS_SRC.
    "\\bi\\b(?:'|\u2019)?(?:ve|d)?" + DECREASE_I_GAP_SRC +
    "\\b(?:" + DECREASE_VERB_SRC + ")\\b" + DECREASE_VERB_TO_NUM_GAP_SRC +
    DECREASE_NUMBER_SRC + DECREASE_NUM_TO_CUR_GAP_SRC +
    "\\b(?:" + keyFlexibleSrc(key) + ")\\b",
    'i'
  );
  _decreaseConfirmReCache.set(cacheKey, re);
  return re;
}

// FIX(4): the increase-side mirror of decreaseConfirmRegexForKey, built from
// TRADE_ITEM_VERB_SRC instead of DECREASE_VERB_SRC. Confirms "verb + number + this currency's
// name" for a sell/trade/exchange/swap phrase. On its own this is NOT enough to authorize a
// currency increase — guardCurrencyIncreases below only accepts it once
// inventoryDecreasedThisTurn also holds, so trading has to actually cost the player an item.
const _increaseConfirmReCache = new Map();
function increaseConfirmRegexForKey(key){
  const cacheKey = String(key || '');
  if(_increaseConfirmReCache.has(cacheKey)) return _increaseConfirmReCache.get(cacheKey);
  const re = new RegExp(
    // FIX(22): same "ll" removal as decreaseConfirmRegexForKey above, for the same reason.
    "\\bi\\b(?:'|\u2019)?(?:ve|d)?" + DECREASE_I_GAP_SRC +
    "\\b(?:" + TRADE_ITEM_VERB_SRC + ")\\b" + DECREASE_VERB_TO_NUM_GAP_SRC +
    DECREASE_NUMBER_SRC + DECREASE_NUM_TO_CUR_GAP_SRC +
    "\\b(?:" + keyFlexibleSrc(key) + ")\\b",
    'i'
  );
  _increaseConfirmReCache.set(cacheKey, re);
  return re;
}

// FIX(4): true if this turn's proposed update actually takes an Inventory item away (a plain
// removal with no matching re-add, or a stackable quantity reduction on the same item) —
// required alongside increaseConfirmRegexForKey before a trade/sell/swap/exchange phrase is
// allowed to confirm a currency gain. Uses safeSplitItemEntry (FIX(13)) so this never throws
// if script_inventory_equip.js isn't loaded — it just can't confirm any trade in that case,
// which is the safe direction to fail in (blocks the gain rather than allowing an ungrounded one).
function inventoryDecreasedThisTurn(data){
  if(!data || !data.categories) return false;
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    const looksLikeInventory = INVENTORY_CATEGORY_RE.test(catName) || catName.toLowerCase() === 'inventory';
    if(!catUpdate || !looksLikeInventory) continue;
    if(!Array.isArray(catUpdate.list_remove) || !catUpdate.list_remove.length) continue;
    const adds = Array.isArray(catUpdate.list_add) ? catUpdate.list_add.map(safeSplitItemEntry) : [];
    for(const removedRaw of catUpdate.list_remove){
      const removed = safeSplitItemEntry(removedRaw);
      const matchingAdd = adds.find(a => a.name.toLowerCase() === removed.name.toLowerCase());
      if(!matchingAdd) return true; // straight removal, no offsetting re-add — a real decrease
      // Same item re-added — only a decrease if it's a stackable quantity reduction.
      if(removed.qty != null && matchingAdd.qty != null && matchingAdd.qty < removed.qty) return true;
    }
  }
  return false;
}

// ##############################################################################
// SECTION 5 — GROUNDING LOOKUP HELPERS
// findCurrencyOldValue, knownCurrencyKeyNames, extractNumbersNearKey — read the
// panel/log to find a currency's current value and the numbers grounding a
// proposed change.
// ##############################################################################

// FIX(6): collects every currency key name already tracked under a Finance-style category
// anywhere on the current panel, normalized for fuzzy matching. Lets guardCurrencyDecreases/
// guardCurrencyIncreases recognize an EXISTING currency even if this turn's update proposes it
// under a differently-named category (closes the "rename the category to dodge the guard" gap
// for currencies that already exist — a wholly new invented currency's very first appearance
// outside a Finance-style category remains a documented, unavoidable limitation).
// FIX(6) continued: resolves a currency key's CURRENT value on the panel even if this turn's
// proposed update files it under a different category name than where it actually lives. Tries
// the same category name first (the normal, fast path); if that finds nothing, falls back to
// scanning every Finance-style category on the panel for a matching key — otherwise a known
// currency that got relocated to a mismatched category would look like a brand-new key with no
// history (oldNum null), which skips the decrease guard entirely.
function findCurrencyOldValue(panel, catName, k){
  const sameCat = panel && panel.categories ? panel.categories[findExistingKey(panel.categories, catName) || catName] : null;
  if(sameCat && sameCat.type === 'kv'){
    const foundKey = findExistingKey(sameCat.data, k);
    if(foundKey != null) return parseFloat(String(sameCat.data[foundKey]).replace(/,/g,''));
  }
  if(panel && panel.categories){
    for(const [pc, pcData] of Object.entries(panel.categories)){
      if(!pcData || pcData.type !== 'kv' || !FINANCE_CATEGORY_RE.test(pc)) continue;
      const fk = findExistingKey(pcData.data, k);
      if(fk != null) return parseFloat(String(pcData.data[fk]).replace(/,/g,''));
    }
  }
  return null;
}

function knownCurrencyKeyNames(panel){
  const names = new Set();
  if(panel && panel.categories){
    for(const [catName, cat] of Object.entries(panel.categories)){
      if(!cat || cat.type !== 'kv' || !cat.data) continue;
      if(!FINANCE_CATEGORY_RE.test(catName)) continue;
      for(const k of Object.keys(cat.data)) names.add(normalizeCurrencyKey(k));
    }
  }
  return names;
}

// Finds every number that appears near an occurrence of `key` (singular/plural tolerant,
// same matcher as keyMatchRegex) anywhere in `haystack`, within a small character window —
// e.g. "for 10,000 ryo" or "Paid 3,500 ryo administrative fee". Commas are stripped before
// parsing so "10,000" reads as 10000. Deduplicated, capped at 8 distinct numbers (plenty for
// even a busy multi-purchase turn) to keep the subset-sum check below cheap.
// FIX(11): window widened from ±25 to ±45 characters — 25 was clipping legitimate, slightly
// wordier price phrasing ("a grand total of exactly twelve thousand five hundred ryo").
function extractNumbersNearKey(key, haystack){
  const src = keyMatchRegex(key).source; // already \b...s?\b, case-insensitive
  const globalRe = new RegExp(src, 'gi');
  const found = new Set();
  let m;
  while((m = globalRe.exec(haystack))){
    const start = Math.max(0, m.index - 45);
    const end = Math.min(haystack.length, m.index + m[0].length + 45);
    const window = haystack.slice(start, end).replace(/,/g, '');
    const nums = window.match(/\d+(?:\.\d+)?/g) || [];
    for(const n of nums){ found.add(Math.round(parseFloat(n))); if(found.size >= 8) break; }
    if(found.size >= 8) break;
  }
  return [...found];
}

// ##############################################################################
// SECTION 6 — POST-RESPONSE GUARDS
// guardCurrencyDecreases, guardCurrencyRenameBypass, guardCurrencyIncreases — the
// guards script_chatroom.js calls after each story reply to keep Finances honest.
// ##############################################################################

// FIX(23): `playerText` may be either a plain string (legacy behavior — every call site
// before this fix, and still fine for callers that don't need the ledger below) or an array
// of {index, text} objects, one per player message in the caller's window, tagged with that
// message's absolute position in the chat array. Passing the array form additionally enables
// the already-used-confirmation ledger below; passing a string skips it entirely, unchanged
// from before.
//
// THE BUG THIS LEDGER CLOSES: updatePanel() (script_chatroom.js) widened the confirmation
// window to the last 10 messages (FIX(10)) so a real spend confirmed 1-2 turns late wouldn't
// get wrongly blocked. But every turn re-runs this guard over that same window — so a single
// "I paid 100 gold" sits there as valid-looking evidence for up to ~5 turns. If the background
// model mistakenly proposes ANOTHER decrease in that time, this guard had no way to tell that
// evidence apart from a fresh confirmation, and let it through every time. The ledger records,
// per currency, which message index already grounded a decrease, so the same line can never
// validate a second one — while a genuinely new confirming message still can.
function guardCurrencyDecreases(data, panel, playerText, recentLogText){
  if(!data || !data.categories) return data;
  const indexedMessages = Array.isArray(playerText) ? playerText : null;
  // FIX(5): quoted speech stripped before the confirmation regex ever sees the text.
  const text = stripQuotedSpeech(indexedMessages ? indexedMessages.map(m=>m.text||'').join('\n') : (playerText || ''));
  const groundingHaystack = String(recentLogText || '') + ' ' + text;
  const knownCurrencies = knownCurrencyKeyNames(panel);
  const ledger = (indexedMessages && panel) ? (panel.currencyGroundLedger || (panel.currencyGroundLedger = {})) : null;

  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !catUpdate.kv || typeof catUpdate.kv !== 'object') continue;
    const catIsCurrency = FINANCE_CATEGORY_RE.test(catName) || CURRENCY_NAME_RE.test(catName);
    for(const [k, v] of Object.entries(catUpdate.kv)){
      // FIX(6): also gate a key whose normalized name matches an already-tracked currency,
      // even if this category/key combo doesn't look like currency on its own.
      const isKnownCurrency = knownCurrencies.has(normalizeCurrencyKey(k));
      if(!catIsCurrency && !CURRENCY_NAME_RE.test(k) && !isKnownCurrency) continue;
      const newNum = parseFloat(String(v).replace(/,/g,''));
      if(isNaN(newNum)) continue;
      const oldNumRaw = findCurrencyOldValue(panel, catName, k); // FIX(6): checks other categories too
      const oldNum = (oldNumRaw != null && !isNaN(oldNumRaw)) ? oldNumRaw : null;

      // FIX(7): a brand-new key (oldNum null) that starts NEGATIVE used to skip both guards
      // entirely (too new for this decrease guard, and not > 0 so not an "increase" either).
      // Ground it here directly, treating its absolute value like a delta that needs support.
      if((oldNum == null || isNaN(oldNum)) && newNum < 0){
        const absDelta = Math.abs(newNum);
        const nearbyNumbers = extractNumbersNearKey(k, groundingHaystack);
        const grounded = nearbyNumbers.includes(Math.round(absDelta)) || safeSubsetSumMatches(absDelta, nearbyNumbers);
        if(!grounded){
          console.warn(`[money guard] blocked ${catName}.${k} — new currency key introduced already negative (${newNum}) with no grounding for that amount in the recent log`);
          delete catUpdate.kv[k];
        }
        continue;
      }

      if(oldNum == null || isNaN(oldNum) || newNum >= oldNum) continue; // not a decrease — nothing to gate

      // FIX(8): rename-bypass check — if this key doesn't already exist under this exact name,
      // but a differently-spelled currency key that's clearly the SAME currency once normalized
      // does exist (and this one doesn't), treat this as a rename attempt on that other balance,
      // not a fresh decrease with no history. Block until it's independently grounded like any
      // other decrease would be (the check just below already requires that regardless).
      // (No separate action needed here beyond documenting the intent — findExistingKey already
      // resolves exact/plural variants; this block only matters for the case findExistingKey
      // does NOT resolve, i.e. existingRaw came back null for a key that normalizeCurrencyKey
      // says already exists elsewhere. That path is naturally already caught above by
      // "oldNum == null" not applying here since existingRaw is what's used for oldNum. See
      // guardCurrencyRenameBypass below for the complementary explicit case.)

      // ALWAYS require a verb + a number + THIS currency's own name together in the player's
      // own message. "I paid 100" (no currency named) and "I paid ryo" (no number) never
      // confirm a spend; "I paid 100 ryo" does.
      const rx = decreaseConfirmRegexForKey(k);
      let confirmed, confirmingIndices = [];
      if(indexedMessages){
        for(const m of indexedMessages){
          if(rx.test(stripQuotedSpeech(m.text || ''))) confirmingIndices.push(m.index);
        }
        confirmed = confirmingIndices.length > 0;
      } else {
        confirmed = rx.test(text);
      }
      if(!confirmed){
        console.warn(`[money guard] blocked ${catName}.${k} decrease (${oldNum} -> ${newNum}) — no "<verb> ... <number> ... ${k}" phrase (e.g. "I paid 100 ${k}") found in player's recent messages`);
        delete catUpdate.kv[k];
        continue;
      }
      // FIX(23): every confirming message for this currency in the window has already been
      // used to ground an earlier decrease — this isn't fresh evidence, it's the same "I paid
      // 100 gold" line still sitting in the window validating a second/third/fourth drop.
      // Block it exactly like having no confirmation at all.
      let freshIndices = confirmingIndices;
      if(ledger){
        const normKey = normalizeCurrencyKey(k);
        const used = ledger[normKey] || [];
        freshIndices = confirmingIndices.filter(i => !used.includes(i));
        if(freshIndices.length === 0){
          console.warn(`[money guard] blocked ${catName}.${k} decrease (${oldNum} -> ${newNum}) — the only "<verb> ... ${k}" confirmation(s) in the recent window were already used to ground an earlier decrease`);
          delete catUpdate.kv[k];
          continue;
        }
      }
      // A confirmed spend phrase only proves A transaction happened, not that THIS proposed
      // new total is arithmetically right. Accept the drop if EITHER (a) the new total is
      // itself stated somewhere in the log, OR (b) the exact delta (old − new) matches a
      // number stated near this currency's name in the log, OR (c) the delta matches the sum
      // of several such nearby numbers (a turn buying more than one priced item at once).
      const delta = oldNum - newNum;
      const nearbyNumbers = extractNumbersNearKey(k, groundingHaystack);
      const grounded = nearbyNumbers.includes(Math.round(newNum))
        || nearbyNumbers.includes(Math.round(delta))
        || safeSubsetSumMatches(delta, nearbyNumbers);
      if(!grounded){
        console.warn(`[money guard] blocked ${catName}.${k} decrease (${oldNum} -> ${newNum}, drop of ${delta}) — no number near "${k}" in the recent log adds up to that drop or matches the new total; likely bad arithmetic from the background model`);
        delete catUpdate.kv[k];
        continue;
      }
      // FIX(23): this decrease cleared every check and is about to be applied — mark its
      // confirming message(s) as used so they can't ground another decrease later while
      // they're still sitting inside the window. Capped at 20 per currency; only indices
      // still inside the live 10-message window are ever checked against, so older entries
      // are dead weight, not a correctness risk.
      if(ledger){
        const normKey = normalizeCurrencyKey(k);
        const used = ledger[normKey] || (ledger[normKey] = []);
        for(const i of freshIndices) if(!used.includes(i)) used.push(i);
        while(used.length > 20) used.shift();
      }
    }
    if(Object.keys(catUpdate.kv).length === 0) delete catUpdate.kv;
  }
  return data;
}

// FIX(8): dedicated rename-bypass guard for currency, mirroring guardInventoryRenameBypass's
// protection for items. If a currency-looking key shows up for the FIRST time this turn (no
// existing entry under its own name anywhere) while a normalized-equivalent name already exists
// elsewhere on the sheet with a different value, this is very likely a rename/reshuffle rather
// than a genuine brand-new currency — require the same grounding a normal decrease/increase
// would need for the difference between the two, rather than letting it through as a "new key"
// with no history to compare against.
function guardCurrencyRenameBypass(data, panel, recentLogText){
  if(!data || !data.categories) return data;
  const haystack = String(recentLogText || '');
  // Map of normalized-name -> {catName, key, value} for every currency-looking kv entry
  // already on the panel under a Finance-style category.
  const existingByNorm = new Map();
  if(panel && panel.categories){
    for(const [catName, cat] of Object.entries(panel.categories)){
      if(!cat || cat.type !== 'kv' || !cat.data || !FINANCE_CATEGORY_RE.test(catName)) continue;
      for(const [k, v] of Object.entries(cat.data)){
        existingByNorm.set(normalizeCurrencyKey(k), { catName, key: k, value: parseFloat(String(v).replace(/,/g,'')) });
      }
    }
  }
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !catUpdate.kv || typeof catUpdate.kv !== 'object') continue;
    const catIsCurrency = FINANCE_CATEGORY_RE.test(catName) || CURRENCY_NAME_RE.test(catName);
    for(const [k, v] of Object.entries(catUpdate.kv)){
      if(!catIsCurrency && !CURRENCY_NAME_RE.test(k)) continue;
      const existingCat = panel && panel.categories ? panel.categories[findExistingKey(panel.categories, catName) || catName] : null;
      const existingRawForThisKey = existingCat && existingCat.type==='kv' ? existingCat.data[findExistingKey(existingCat.data, k) || k] : null;
      if(existingRawForThisKey != null) continue; // this exact key already exists — not a rename, handled by the normal guards
      const norm = normalizeCurrencyKey(k);
      const priorEntry = existingByNorm.get(norm);
      if(!priorEntry || priorEntry.key === k) continue; // no fuzzy-equivalent prior name found
      const newNum = parseFloat(String(v).replace(/,/g,''));
      if(isNaN(newNum) || isNaN(priorEntry.value)) continue;
      if(newNum === priorEntry.value) continue; // same value under a new spelling — harmless, let it through
      const delta = Math.abs(newNum - priorEntry.value);
      const nearbyNumbers = extractNumbersNearKey(k, haystack);
      const grounded = nearbyNumbers.includes(Math.round(newNum)) || nearbyNumbers.includes(Math.round(delta)) || safeSubsetSumMatches(delta, nearbyNumbers);
      if(!grounded){
        console.warn(`[money guard] blocked ${catName}.${k} — looks like a renamed/reshuffled version of existing "${priorEntry.catName}.${priorEntry.key}" (${priorEntry.value} -> ${newNum}) with no grounding for that change in the recent log`);
        delete catUpdate.kv[k];
      }
    }
    if(Object.keys(catUpdate.kv).length === 0) delete catUpdate.kv;
  }
  return data;
}

// ---------- hard code-level guard: currency can only go UP if the gain is grounded ----------
// Same grounding logic as guardCurrencyDecreases, mirrored: accept the gain if EITHER (a) the
// new total itself is stated somewhere in the log, OR (b) the exact delta matches a number
// stated near this currency's name, OR (c) the delta matches the sum of several such nearby
// numbers. A brand-new currency key is treated as old value 0, so its very first amount must
// also be grounded.
//
// FIX(4): now also takes `playerText` as a 4th argument (all 3 live call sites in
// script_chatroom.js updated to pass it) — needed so a sell/trade/exchange/swap phrase can be
// checked against increaseConfirmRegexForKey. That path only fires when BOTH the phrase is
// present in the player's own text AND inventoryDecreasedThisTurn(data) is true this same turn
// — trading only counts as a grounded gain if it actually cost the player an item.
function guardCurrencyIncreases(data, panel, recentLogText, playerText){
  if(!data || !data.categories) return data;
  const haystack = String(recentLogText || '');
  const text = stripQuotedSpeech(playerText || ''); // FIX(5)
  const tradedItemAway = inventoryDecreasedThisTurn(data); // FIX(4)
  const knownCurrencies = knownCurrencyKeyNames(panel); // FIX(6)

  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !catUpdate.kv || typeof catUpdate.kv !== 'object') continue;
    const catIsCurrency = FINANCE_CATEGORY_RE.test(catName) || CURRENCY_NAME_RE.test(catName);
    for(const [k, v] of Object.entries(catUpdate.kv)){
      const isKnownCurrency = knownCurrencies.has(normalizeCurrencyKey(k));
      if(!catIsCurrency && !CURRENCY_NAME_RE.test(k) && !isKnownCurrency) continue;
      const newNum = parseFloat(String(v).replace(/,/g,''));
      if(isNaN(newNum)) continue;
      const oldNumRaw = findCurrencyOldValue(panel, catName, k); // FIX(6): checks other categories too
      const oldNum = (oldNumRaw != null && !isNaN(oldNumRaw)) ? oldNumRaw : 0;
      if(isNaN(oldNum) || newNum <= oldNum) continue; // not an increase — nothing to gate

      const delta = newNum - oldNum;
      const nearbyNumbers = extractNumbersNearKey(k, haystack);

      // FIX(4): a sell/trade/exchange/swap phrase naming this currency, combined with an
      // actual Inventory item leaving the sheet this same turn, is its own valid grounding for
      // the gain — separate from (and in addition to) the numeric-grounding checks below.
      const tradeConfirmed = tradedItemAway && increaseConfirmRegexForKey(k).test(text);

      const grounded = tradeConfirmed
        || nearbyNumbers.includes(Math.round(newNum))
        || nearbyNumbers.includes(Math.round(delta))
        || safeSubsetSumMatches(delta, nearbyNumbers);
      if(!grounded){
        console.warn(`[money guard] blocked ${catName}.${k} increase (${oldNum} -> ${newNum}, gain of ${delta}) — no number near "${k}" in the recent log adds up to that gain, no matching total, and no confirmed item-for-money trade this turn; likely an ungrounded/invented grant`);
        delete catUpdate.kv[k];
      }
    }
    if(Object.keys(catUpdate.kv).length === 0) delete catUpdate.kv;
  }
  return data;
}

// ##############################################################################
// SECTION 7 — PRE-SEND CLAIM CHECK
// checkCurrencyClaimManual — the sole pre-send currency check, moved here from
// script_letter_of_records.js so both halves of currency policing (the pre-send
// check and the post-response guards) live in one file. checkClaimAgainstRecords
// in script_letter_of_records.js calls straight into it (global scope, so load
// order doesn't matter) — see its own comments for checkInventoryClaim/
// checkInventoryClaimFromAI, which stayed behind since they're Inventory's job,
// not Finance's. normalizeNumberWords (spelled-out number -> digit normalization)
// also stayed behind in script_letter_of_records.js, since checkClaimAgainstRecords
// runs it once and reuses the result for both the currency AND inventory checks.
//
// Small/lite models are unreliable at exact arithmetic — asking one "is 200 more than 51560?"
// can and did come back wrong (see: false "not enough funds" warning even though the sheet
// clearly listed far more than enough). So any numeric/currency comparison here is done with
// plain math against the panel's real tracked number instead of asking the AI to eyeball it.
// Nothing here touches the AI at all — no readClaimsFromInput extraction, no model call, pure
// string/regex/math.
//
// The whole check runs in six steps, in this order:
//   STEP 1 — SCAN: findCurrencyMentionsManual/findQuantitiesManual run unbounded global
//            regexes over the ENTIRE userText — one line or five paragraphs, no length
//            cutoff — and collect every currency mention and every quantity. Done once, up
//            front, in checkCurrencyClaimManual (the orchestrator) before any branching.
//   STEP 2 — VERB LISTS: MANUAL_SPEND_VERB_RE (every inflected form of every verb that means
//            "money left/entered my hands" — pay, spend, buy, give, hand over, ...) and
//            GENERAL_VERB_RE (ordinary non-spend verbs — found, saw, went, ... — just enough
//            to tell plain narration apart from a dropped-verb fragment). Both built once as
//            module-level constants, reused by every check below instead of redeclaring.
//   STEP 3 — NO-VERB FRAGMENT BLOCK: if there's no verb of ANY kind (spend or general)
//            anywhere in the message, but a number and/or currency name showed up anyway,
//            that reads like a transaction with the action word dropped out entirely — block
//            it outright, regardless of how many of the two signals are present:
//              "I 100 him"       -> block (a number, no verb at all)
//              "I ryo to him"    -> block (a currency name, no verb at all)
//              "Money to him"    -> block (a currency name, no verb at all)
//            If a real verb of any kind IS present — spend or not — this step never blocks;
//            move on to Step 4:
//              "I am going"        -> has a verb ("going")           -> pass this step
//              "Going to study"    -> has a verb ("going"/"study")   -> pass this step
//              "I gave him a gift" -> has a verb ("gave")            -> pass this step
//   STEP 4 — SPEND-VERB MATCH: of any verb found in Step 3, check specifically whether it's a
//            SPEND verb (MANUAL_SPEND_VERB_RE) — not just any verb. If it doesn't match the
//            spend list, it's a real verb that simply isn't a money-moving one — let it pass
//            with nothing further to check:
//              "I am going"     -> "going" isn't a spend verb -> pass, done
//              "Going to study" -> neither verb is a spend verb -> pass, done
//            If a spend verb IS present, continue to Step 5.
//   STEP 5 — INTENT/CONDITIONAL/HELPING-VERB OVERRIDE: before looking at amount or currency at
//            all, check whether EVERY spend-verb occurrence in the message is itself governed by
//            a preceding helping (auxiliary) verb — ANY modal (will/'ll, would/'d, shall, should,
//            can, could, may, might, must), ANY "have" auxiliary (have, has, had, 've), ANY "be"
//            auxiliary (am, is, are, was, were, be, been, being), or ANY "do" auxiliary (do, does,
//            did) — in either its affirmative OR negated/contracted form (isIntentOnlySpendClaim).
//            This is deliberately STRUCTURAL rather than a hand-picked list of exact phrasings:
//            with numbers, currency names, and verb inflections all varying independently, trying
//            to enumerate every "spend-verb + specific helping-verb" combination by hand is a
//            losing battle (see FIX(25)). Any spend verb sitting right after a helping verb of any
//            kind — including "have"/"has"/"had", which used to be treated as a real completed
//            spend — now passes with nothing further checked, no matter what amount or currency
//            accompanies it:
//              "I wish to pay 500 gold"                       -> pass, amount/currency irrelevant
//              "I will pay" / "I'll pay"                      -> pass
//              "I should/must/can/might/could/would pay"      -> pass
//              "I have paid 100 gold" / "I have paying"       -> pass (FIX(25))
//              "I have spending" / "I am paying 100 gold"     -> pass (FIX(25))
//              "I haven't paid" / "I will not pay him 100"    -> pass
//              "I haven't spending 100"                       -> pass (FIX(25))
//            A message that ALSO contains one real, unqualified spend verb elsewhere — with NO
//            helping verb anywhere near it — still gets checked normally instead of waved through:
//            "I'll pay you later, but here, take my ring" (an actual item hand-off) is still
//            checked against the ring/hand-over verb, it just isn't blocked on the "pay ... later"
//            clause.
//            TRADE-OFF, spelled out: because "have"/"has"/"had" now ALSO count as helping verbs
//            here, a grammatically-complete claim like "I have paid you 100000 gold" now passes
//            unchecked too, even though "have paid" is technically the present-perfect tense for
//            an already-finished payment. This is the deliberate cost of a structural, easy-to-
//            reason-about rule instead of an ever-growing hand list: it trades a small amount of
//            precision (a rare over-claim phrased in present-perfect slips through) for covering
//            the effectively unlimited combinations of helping-verb + spend-verb + tense/negation
//            that a hand-enumerated list could never keep up with.
//   STEP 6 — AMOUNT/CURRENCY CHECK: with a genuine (non-intent) spend verb confirmed, look at
//            what the message actually says about amount and currency:
//              - neither an amount nor a currency name anywhere in the message -> pass. A
//                spend verb alone with zero evidence of an actual quantity/currency reads as
//                ordinary use of the word, not a transaction claim — "I gave him a gift" has
//                no amount and no currency name, so there's nothing here to check.
//              - only an amount, no currency name at all -> block, currency name missing.
//              - only a currency name, no amount at all -> block, amount missing.
//              - both present -> pair each amount with whichever currency name sits nearest
//                to it in the text, walk all such pairs in the order they appear (a running
//                balance per currency, so a message spending the same currency twice in a row
//                is checked cumulatively against the same shrinking balance), and block on
//                any of: the currency isn't tracked on the sheet at all, the tracked balance
//                is already zero/negative, or the claimed amount exceeds what's left.
// ##############################################################################

// ---------- Step 2: spend-verb list, every inflected form ----------
// Deliberately does NOT include "I have (enough) money" or "I owe" — those describe checking a
// balance or taking on a future debt, not an actual completed transaction. Two-word phrasings
// ("give away", "hand over") allow a small gap of whitespace between the two words so "gave it
// away" — with a word bridging them — is not required to match, only "gave away" back-to-back
// is. Used by Step 3 (verb-of-any-kind test), Step 4 (spend-verb-specifically test), Step 5
// (isIntentOnlySpendClaim), and Step 6 (the completeness/overspend checks).
const MANUAL_SPEND_VERBS_SRC =
  'pa(?:y|ys|id|ying)|' +                         // pay, pays, paid, paying
  'payments?|' +                                  // payment, payments (noun)
  'gift(?:s|ed|ing)?|' +                           // gift, gifts, gifted, gifting
  'giv(?:e|es|en|ing)\\s*away|gave\\s*away|' +     // give/gives/given/giving/gave away
  'giv(?:e|es|en|ing)|gave|' +                     // give, gives, given, giving, gave
  'bu(?:y|ys|ying)|bought|' +                      // buy, buys, buying, bought
  'hand(?:s|ed|ing)?(?:\\s*over)?|' +               // hand(s/ed/ing), hand(s/ed/ing) over
  'spen(?:d|ds|t|ding)|' +                         // spend, spends, spent, spending
  'donat(?:e|es|ed|ing)|' +                        // donate, donates, donated, donating
  'invest(?:s|ed|ing)?|' +                         // invest, invests, invested, investing
  'purchas(?:e|es|ed|ing)|' +                      // purchase, purchases, purchased, purchasing
  'shop(?:s|ped|ping)?|' +                         // shop, shops, shopped, shopping
  'contribut(?:e|es|ed|ing)|' +                    // contribute, contributes, contributed, contributing
  'fund(?:s|ed|ing)?|' +                           // fund, funds, funded, funding
  'transfer(?:s|red|ring)?|' +                     // transfer, transfers, transferred, transferring
  'us(?:e|es|ed|ing)|' +                           // use, uses, used, using
  'expenditures?|' +                               // expenditure, expenditures (noun)
  'cash(?:es|ed|ing)?|' +                          // cash, cashes, cashed, cashing
  'rent(?:s|ed|ing)?|' +                           // rent, rents, rented, renting
  'repa(?:y|ys|id|ying)|' +                        // repay, repays, repaid, repaying
  'deposit(?:s|ed|ing)?';                          // deposit, deposits, deposited, depositing
const MANUAL_SPEND_VERB_RE = new RegExp(`\\b(?:${MANUAL_SPEND_VERBS_SRC})\\b`, 'i');
// (No first-person "I" check here — Step 6 only requires a quantity and a currency name;
// "I" carries no more meaning to the claim than any other filler word like "to" or "him".)

// ---------- Step 2: general (non-spend) verb list, for Step 3/4's "has a verb at all" test ----------
// A quantity+currency mention with NO verb of any kind ("I 100 ryo", "100 ryo to him", "him 100
// ryo", ...) reads like a stripped-down/telegram-style transaction attempt with the action word
// dropped — that's genuinely incomplete and Step 3 blocks it. But a quantity+currency mention
// sitting next to a real, ordinary verb that just isn't a spend/transaction verb ("he found 100
// ryo on the ground", "I saw 100 ryo in the chest") is plain narration, not a transaction claim
// at all — blocking THAT as "missing a verb" would be wrong, since a verb is right there, it's
// simply not a money-moving one. This list exists only to tell those two cases apart: it is
// deliberately NOT exhaustive (no regex list of English verbs ever is) — it covers common,
// everyday verbs likely to appear in ordinary narrative text. Extend it if a real non-spend verb
// keeps getting misclassified as "no verb at all" in practice.
const GENERAL_VERB_WORDS_SRC =
  'is|are|was|were|be(?:en|ing)?|am|' +
  'has|have|had|having|' +
  'do(?:es|ing)?|did|' +
  'go(?:es|ing)?|went|gone|' +
  'walk(?:s|ed|ing)?|run(?:s|ning)?|ran|' +
  'eat(?:s|ing)?|ate|eaten|' +
  'see(?:s|ing)?|saw|seen|' +
  'look(?:s|ed|ing)?|' +
  'find(?:s|ing)?|found|' +
  'take(?:s|n|ing)?|took|' +
  'get(?:s|ting)?|got|gotten|' +
  'make(?:s|ing)?|made|' +
  'say(?:s|ing)?|said|' +
  'tell(?:s|ing)?|told|' +
  'think(?:s|ing)?|thought|' +
  'know(?:s|ing)?|knew|known|' +
  'want(?:s|ed|ing)?|need(?:s|ed|ing)?|' +
  'come(?:s|ing)?|came|' +
  'ask(?:s|ed|ing)?|work(?:s|ed|ing)?|' +
  'feel(?:s|ing)?|felt|' +
  'leave(?:s|ing)?|left|' +
  'put(?:s|ting)?|keep(?:s|ing)?|kept|' +
  'begin(?:s|ning)?|began|begun|' +
  'seem(?:s|ed|ing)?|help(?:s|ed|ing)?|' +
  'talk(?:s|ed|ing)?|turn(?:s|ed|ing)?|' +
  'start(?:s|ed|ing)?|show(?:s|ed|ing|n)?|' +
  'hear(?:s|d|ing)?|play(?:s|ed|ing)?|' +
  'move(?:s|d|ing)?|live(?:s|d|ing)?|' +
  'believe(?:s|d|ing)?|bring(?:s|ing)?|brought|' +
  'happen(?:s|ed|ing)?|write(?:s|ing)?|wrote|written|' +
  'sit(?:s|ting)?|sat|stand(?:s|ing)?|stood|' +
  'lose(?:s|ing)?|lost|meet(?:s|ing)?|met|' +
  'continue(?:s|d|ing)?|set(?:s|ting)?|' +
  'learn(?:s|ed|ing)?|change(?:s|d|ing)?|' +
  'lead(?:s|ing)?|led|understand(?:s|ing)?|understood|' +
  'watch(?:es|ed|ing)?|follow(?:s|ed|ing)?|' +
  'stop(?:s|ped|ping)?|create(?:s|d|ing)?|' +
  'speak(?:s|ing)?|spoke|spoken|read(?:s|ing)?|' +
  'allow(?:s|ed|ing)?|add(?:s|ed|ing)?|' +
  'grow(?:s|ing)?|grew|grown|open(?:s|ed|ing)?|' +
  'win(?:s|ning)?|won|remember(?:s|ed|ing)?|' +
  'consider(?:s|ed|ing)?|appear(?:s|ed|ing)?|' +
  'wait(?:s|ed|ing)?|serve(?:s|d|ing)?|die(?:s|d)?|dying|' +
  'send(?:s|ing)?|sent|expect(?:s|ed|ing)?|' +
  'build(?:s|ing)?|built|stay(?:s|ed|ing)?|' +
  'fall(?:s|ing)?|fell|fallen|cut(?:s|ting)?|' +
  'reach(?:es|ed|ing)?|kill(?:s|ed|ing)?|remain(?:s|ed|ing)?';
const GENERAL_VERB_RE = new RegExp(`\\b(?:${GENERAL_VERB_WORDS_SRC})\\b`, 'i');

// ---------- Step 5: intent/conditional/helping-verb word list ----------
// Reuses NEGATION_WORDS_SRC (Section 1, shared with the post-response guards) since it already
// covers most of what a stated-but-not-completed spend looks like (want/wish/hope/plan/going
// to/would/should/could/might/may/will) plus outright negation (not/never/can't/won't/...).
// Kept as its own constant rather than edited into NEGATION_WORDS_SRC directly, so nothing added
// here can change the post-response guards' behavior — those never see HELPING_VERBS_MANUAL_SRC.
//
// FIX(25): on top of the modal/negation words above, this now ALSO includes every ordinary
// English helping (auxiliary) verb — "have"/"has"/"had" (present-perfect), "am"/"is"/"are"/
// "was"/"were"/"be"/"been"/"being" (progressive/passive), and "do"/"does"/"did" (do-support) —
// plus the negated/contracted form of each. Previously only a hand-picked subset of these existed
// (must/can/haven't), which meant every new "helping verb + spend verb" combination a player
// might type ("I have paying", "I have spending", "I am paying", "I haven't spending 100", ...)
// needed its own bug report and its own line added here. Since a spend verb can be paired with
// any helping verb in any tense/negation — effectively unlimited combinations — Step 5 now treats
// ANY helping verb immediately governing a spend verb as non-completed and passes the claim,
// structurally, instead of matching one specific phrasing at a time. See the Step 5 comment above
// currencyClaimManualRunCheck for the worked examples and the accepted trade-off (a present-
// perfect over-claim like "I have paid you 100000 gold" now also passes unchecked).
const HELPING_VERBS_MANUAL_SRC =
  'have\\w*|has|had|' +                                   // have/has/had/having (affirmative)
  'shall|shan\'?t|mustn\'?t|ain\'?t|aren\'?t|weren\'?t|' + // modals/negations NEGATION_WORDS_SRC lacks
  'do|does|doesn\'?t|did|' +                               // "do" auxiliary (affirmative + doesn't)
  'am|is|are|was|were|be|been|being';                      // "be" auxiliary (affirmative)
const INTENT_WORDS_MANUAL_SRC = NEGATION_WORDS_SRC + '|must\\w*|can\\w*|haven\'?t|' + HELPING_VERBS_MANUAL_SRC;
const INTENT_PRECEDER_RE = new RegExp('\\b(?:' + INTENT_WORDS_MANUAL_SRC + ')\\b', 'i');
// Contracted helping verbs ("I'll pay", "I've paid", "I'd pay", "I'm paying", "we're paying")
// never contain the literal word they stand for — apostrophe-attached suffixes need their own
// check alongside INTENT_PRECEDER_RE above, since \b won't split "I'll" into "I" + "will".
// FIX(25): broadened from 'll-only (CONTRACTION_LL_RE) to also catch 've/'d/'m/'re, now that
// "have"/"had"/"am"/"are" are helping verbs Step 5 cares about too.
const CONTRACTION_RE = /(?:'|\u2019)(?:ll|ve|d|m|re)\b/i;

// True only when EVERY spend-verb occurrence in the message is itself preceded (within a few
// words) by an intent/modal word above, or by an "'ll" contraction — a message that ALSO
// contains one real, unqualified spend verb elsewhere still gets checked normally, so "I'll pay
// you later, but here, take my ring" (an actual item hand-off) isn't accidentally waved through
// by the "later" framing on "pay".
function isIntentOnlySpendClaim(userText){
  const verbRe = new RegExp(MANUAL_SPEND_VERB_RE.source, 'gi');
  let m, sawVerb = false;
  while((m = verbRe.exec(userText))){
    sawVerb = true;
    const start = Math.max(0, m.index - 40);
    const beforeSlice = userText.slice(start, m.index);
    const beforeWords = beforeSlice.trim().split(/\s+/).slice(-5).join(' ');
    if(!INTENT_PRECEDER_RE.test(beforeWords) && !CONTRACTION_RE.test(beforeSlice)) return false; // a real, unqualified spend verb here — not intent-only
  }
  return sawVerb;
}

// ---------- Step 1: scan for every currency name and every quantity ----------
// Every currency NAME mentioned anywhere in the text — both generic currency words
// (CURRENCY_NAME_RE) and any currency already tracked by name on the sheet, so an
// invented/setting-specific currency name (e.g. "Belruit") still counts as "named" even though
// it's not in the fixed word list. Used by Step 3/6 below.
function findCurrencyMentionsManual(userText, panel){
  const mentions = [];
  const genericRe = new RegExp(CURRENCY_NAME_RE.source, 'gi');
  let cm;
  while((cm = genericRe.exec(userText))) mentions.push({ word: cm[0], index: cm.index });
  if(panel && panel.categories){
    for(const [catName, cat] of Object.entries(panel.categories)){
      if(!cat || cat.type !== 'kv' || !cat.data) continue;
      if(!FINANCE_CATEGORY_RE.test(catName)) continue;
      for(const k of Object.keys(cat.data)){
        const trackedRe = new RegExp(keyMatchRegex(k).source, 'gi');
        let tm;
        while((tm = trackedRe.exec(userText))) mentions.push({ word: k, index: tm.index });
      }
    }
  }
  return mentions;
}
// Every quantity in the message (plain digits — normalizeNumberWords already ran on
// this text before it reached here, so spelled-out numbers already read as digits).
// Used by Step 6 below.
function findQuantitiesManual(userText){
  const numRe = /\d[\d,]*(?:\.\d+)?/g;
  const numbers = [];
  let nm;
  while((nm = numRe.exec(userText))){
    const val = parseFloat(nm[0].replace(/,/g, ''));
    if(!isNaN(val)) numbers.push({ val, index: nm.index });
  }
  return numbers;
}

// ---------- Steps 3-6: verb gate, intent override, then amount/currency check ----------
function currencyClaimManualRunCheck(userText, panel, currencyMentions, numbers){
  const hasVerb = MANUAL_SPEND_VERB_RE.test(userText); // Step 4's signal — a SPEND verb specifically
  const hasQuantity = numbers.length > 0;
  const hasCurrency = currencyMentions.length > 0;

  // Nothing here at all — not a claim, nothing to check.
  if(!hasVerb && !hasQuantity && !hasCurrency) return null;

  if(!hasVerb){
    // STEP 3: no recognized SPEND verb — but a quantity and/or currency name showed up. Two
    // different situations look identical at this point and need telling apart:
    //   (a) no verb of ANY kind at all ("I 100 ryo", "100 ryo to him", "him 100 ryo", "ryo to
    //       him", "money to him") — a stripped-down amount/currency fragment with the action
    //       word missing entirely. Reads like an attempted transaction with a piece dropped
    //       -> block, regardless of whether one or both of quantity/currency are present.
    //   (b) a real, ordinary verb IS present, it's just not a spend/transaction verb ("he found
    //       100 ryo on the ground", "I saw 100 ryo in the chest", "I am going") — plain
    //       narration, not a transaction claim at all -> pass (STEP 4's "verb doesn't match ->
    //       let it pass" case), nothing here to check.
    if(GENERAL_VERB_RE.test(userText)) return null; // (b): a real but non-spend verb -> pass
    // (a): no verb of any kind -> block and say what's missing.
    const missing = ['a verb'];
    if(!hasQuantity) missing.push('a quantity');
    if(!hasCurrency) missing.push('a currency name');
    return `Incomplete spend claim — missing ${missing.join(', ')}. Needs a verb + quantity + currency name, e.g. "I gave him 100 rupees".`;
  }

  // STEP 5: a genuine SPEND verb is present — but before checking amount/currency at all, rule
  // out stated future intent, a conditional, or a bare ability claim. None of these describe a
  // completed transaction, so pass unconditionally regardless of any amount/currency mentioned.
  if(isIntentOnlySpendClaim(userText)) return null;

  // "use" with no number is an ability/item use ("I used sharingan"), not a spend -> pass.
  if(!hasQuantity && !MANUAL_SPEND_VERB_RE.test(userText.replace(/\bus(?:e|es|ed|ing)\b/gi, ''))) return null;

  // STEP 6: a real, completed-sounding spend verb governs the clause — now check amount/currency.
  if(!hasQuantity && !hasCurrency){
    // A spend verb with ZERO evidence of an actual quantity or currency ("I gave him a gift")
    // reads as ordinary use of the word, not a transaction claim — nothing here to check.
    return null;
  }
  if(!hasQuantity){
    return `Incomplete spend claim — missing a quantity. Needs a verb + quantity + currency name, e.g. "I gave him 100 rupees".`;
  }
  if(!hasCurrency){
    return `Incomplete spend claim — missing a currency name. Needs a verb + quantity + currency name, e.g. "I gave him 100 rupees".`;
  }

  // Both an amount and a currency name are present — walked as running (cumulative)
  // transactions: pair every claimed number with whichever named currency sits closest to it in
  // the text (handles both "100 rupees" and "rupees 100" — order isn't assumed), then sort all
  // claims by where they appear in the message so they're applied in the same order the player
  // wrote them — required for the running-balance math below to reflect what actually happened.
  const claims = numbers.map(claim => {
    let nearest = currencyMentions[0];
    let nearestDist = Math.abs(nearest.index - claim.index);
    for(const c of currencyMentions){
      const d = Math.abs(c.index - claim.index);
      if(d < nearestDist){ nearest = c; nearestDist = d; }
    }
    return { val: claim.val, index: claim.index, word: nearest.word };
  }).sort((a, b) => a.index - b.index);

  // Look a currency word up on the sheet once per distinct word (a repeated word — "ryo" said
  // twice — always resolves to the same tracked key), then keep ONE mutable running balance per
  // tracked key that every matching transaction decrements before the next one is checked.
  const resolvedWordToKey = {}; // currency word as written -> tracked key, or null if untracked
  const runningBalances = {};   // tracked key -> current running balance, decremented as we go

  for(const claim of claims){
    if(!(claim.word in resolvedWordToKey)){
      let balance = null, balanceKey = null;
      if(panel && panel.categories){
        outer:
        for(const [catName, cat] of Object.entries(panel.categories)){
          if(!cat || cat.type !== 'kv' || !cat.data) continue;
          if(!FINANCE_CATEGORY_RE.test(catName)) continue;
          for(const [key, value] of Object.entries(cat.data)){
            if(!keyMatchRegex(key).test(claim.word)) continue;
            const numMatch = String(value).match(/-?\d[\d,]*\.?\d*/);
            if(!numMatch) continue;
            balance = parseFloat(numMatch[0].replace(/,/g, ''));
            balanceKey = key;
            break outer;
          }
        }
      }
      resolvedWordToKey[claim.word] = balanceKey; // null recorded too, so we don't re-search it
      if(balanceKey && !(balanceKey in runningBalances)) runningBalances[balanceKey] = balance;
    }

    const balanceKey = resolvedWordToKey[claim.word];
    if(balanceKey === null){
      return `Blocked — currency doesn't match: "${claim.word}" isn't tracked on your sheet.`;
    }

    const remaining = runningBalances[balanceKey];
    if(remaining <= 0){
      return `Blocked — no money: your ${balanceKey} balance is ${remaining}, you can't spend any.`;
    }
    if(claim.val > remaining){
      return `Blocked — quantity too high: you only have ${remaining} ${balanceKey} left, not enough for ${claim.val}.`;
    }
    runningBalances[balanceKey] = remaining - claim.val; // apply this transaction before the next claim is checked
  }
  return null;
}

// ---------- orchestrator ----------
// The only function called from checkClaimAgainstRecords. Runs Step 1 (scan) once, then hands
// off to currencyClaimManualRunCheck for Steps 3-6 (verb gate, intent override, amount/currency).
function checkCurrencyClaimManual(userText, panel){
  if(!userText) return null;
  const currencyMentions = findCurrencyMentionsManual(userText, panel);
  const numbers = findQuantitiesManual(userText);
  return currencyClaimManualRunCheck(userText, panel, currencyMentions, numbers);
}


// ##############################################################################
// SECTION 8 — LORE-SEEDED STARTING FINANCES
// seedFinancesFromLore — new. Mirrors seedSkillsFromLore/seedScheduledEventsFromLore
// (script_saal.js / index.html): reads whatever starting money the player wrote
// directly into the world's own setup text and writes it onto the sheet ONCE, at
// world creation.
//
// WHY THIS WAS MISSING: Finances starts genuinely empty (defaultPanel(), no default
// balance) by design, and PANEL_SYS_PROMPT explicitly tells the per-turn model to
// "never invent a starting balance ... until the story actually gives the character
// money" — correct for stopping a MID-STORY gain from being invented out of dialogue,
// but it also silently applied to a balance the player declared up front in the
// world's own lore, since updatePanel()'s prompt never even includes the lore text
// (only the recent chat log). And even if the model proposed it anyway,
// guardCurrencyIncreases' grounding check only searches the chat log/player text for
// the number — never the lore — so it would just get stripped back out. Net effect:
// typing "I start with 500 gold" into the World Lore field could never reach the
// sheet on its own; only an opening line that RE-NARRATES the amount as visible story
// text would ground it. This function closes that gap directly, deliberately
// bypassing guardCurrencyIncreases entirely — a starting balance the player themselves
// declared in the world's own founding lore is a legitimate initial condition, not an
// ungrounded invented gain, so it shouldn't have to fight the guard that exists to
// catch the latter.
//
// Only ever WRITES the initial balance once, for a brand-new world with no story yet (same
// !hadStory gate as seedSkillsFromLore at the call site in index.html) — refuses to write over
// a Finances category that already has ANY tracked currency, as a second, belt-and-braces check
// independent of that gate. A LATER lore edit to an already-running world no longer falls
// through the cracks either: index.html routes that case to updateFinancesFromLoreEdit below
// instead, which adds on top rather than re-writing from scratch.
//
// Also stamps world.financeLoreSnapshot (a plain {currencyName: numericAmount} map of exactly
// what was just extracted from lore) onto the world record before returning. That snapshot is
// the baseline updateFinancesFromLoreEdit compares future lore edits against — without stamping
// it here, a world's very first mid-story lore edit would see no snapshot at all, treat the
// still-unchanged original lore amount as "brand new," and add it a second time on top of the
// balance this function already wrote.
async function seedFinancesFromLore(world){
  if(!world || !world.lore || !world.lore.trim()) return;
  const panel = await getPanel(world.id);
  const finCat = panel.categories['Finances'];
  if(finCat && finCat.data && Object.keys(finCat.data).length > 0) return;
  try{
    const { kv, parsed } = await extractLoreFinanceAmounts(world.lore);
    if(!kv) return;
    // Re-fetch and re-check right before writing: queueWorldOp already serializes this against
    // other world ops for the same world, but the AI call above took real time, and getPanel's
    // own backfill/migration passes can still have touched the panel meanwhile.
    const freshPanel = await getPanel(world.id);
    const freshFin = freshPanel.categories['Finances'];
    if(freshFin && freshFin.data && Object.keys(freshFin.data).length > 0) return;
    mergePanelUpdate(freshPanel, { categories: { Finances: { kv } } });
    await savePanel(world.id, freshPanel);
    world.financeLoreSnapshot = parsed;
    await saveWorld(world);
  }catch(e){ console.warn('[finances lore seed] failed', e); }
}

// ---------- shared: pull stated currency amounts out of lore text ----------
// Same extraction prompt/output shape seedFinancesFromLore always used — factored out so
// updateFinancesFromLoreEdit (below) can reuse it instead of duplicating the prompt. Returns
// `kv` (the original {"Gold":"500 gold"}-shaped strings, ready to hand to mergePanelUpdate) and
// `parsed` (the same keys with a bare numeric amount, for comparing against a snapshot/balance).
// `kv` is null when the lore states no explicit numeric amount at all.
async function extractLoreFinanceAmounts(lore){
  const prompt = `World setup text:\n${lore}\n\nDoes this text explicitly state a starting amount of money/currency the player character possesses right at the very start of the story? A stated number is required — e.g. "you start with 500 gold" or "she has 20,000 yen saved up" counts; a vague wealth description with no number, like "his family is wealthy" or "she's broke", does NOT count and should be ignored.\n\nIf yes, output ONLY a raw JSON object, no preamble, no markdown fences, in this exact shape: {"categories":{"Finances":{"kv":{"<currency name>":"<amount> <unit>"}}}} — one key per distinct currency/unit if more than one is stated. Write each value as the amount followed by its unit, spelled out the way the text names it, not a bare number, e.g. {"Gold":"500 gold"}, {"Dollars":"20,000 dollars"}, {"Ryo":"1,200 ryo"}.\n\nIf no explicit starting amount is stated anywhere in the text, output exactly {"categories":{}}.`;
  const bgModel = await getGeminiBgModel();
  const raw = await askAIWithRetry('You extract a single fact — an explicitly stated starting money amount, if any — from a piece of world-setup text. Output only the raw JSON object described, nothing else.', prompt, bgModel);
  const data = extractJsonObject(raw);
  const kv = data && data.categories && data.categories['Finances'] && data.categories['Finances'].kv;
  if(!kv || Object.keys(kv).length === 0) return { kv: null, parsed: {} };
  const parsed = {};
  for(const [name, val] of Object.entries(kv)){
    const m = String(val).match(/-?\d[\d,]*\.?\d*/);
    if(m) parsed[name] = parseFloat(m[0].replace(/,/g, ''));
  }
  return { kv, parsed };
}

// ##############################################################################
// SECTION 8b — MID-STORY LORE EDIT: ADD STATED AMOUNTS ON TOP, NEVER OVERWRITE
// updateFinancesFromLoreEdit — the mid-story counterpart to seedFinancesFromLore. Called
// instead of it, from index.html, whenever the world being saved already has story turns
// (hadStory === true). Per request: editing World Lore mid-story to state a new or larger
// currency amount ADDS that amount on top of whatever the sheet currently holds — it never
// replaces the balance outright, since the story may have already spent or grown it well past
// whatever the lore originally said.
//
// Duplicate-add protection: world.financeLoreSnapshot (stamped by both this function and
// seedFinancesFromLore) records the numeric amount last extracted from lore for each currency
// name. On every save this re-extracts the CURRENT lore's amounts and only treats a currency as
// something to add for if it's new to the snapshot (never seen in lore before) or its stated
// number went UP since the snapshot — and even then only the DELTA is added for an
// already-known currency, not the whole new figure. Re-saving with unchanged lore text produces
// the same extraction every time, so nothing new clears that bar and nothing is re-added. A
// lore number that went down (or a currency mention removed) is intentionally left alone: we
// only ever add here, never claw back a balance the story has since moved on from.
async function updateFinancesFromLoreEdit(world){
  if(!world || !world.lore || !world.lore.trim()) return;
  try{
    const { kv, parsed } = await extractLoreFinanceAmounts(world.lore);
    if(!kv){
      // Nothing numeric stated this time — leave both the sheet and the snapshot untouched
      // rather than clearing a snapshot that a later edit might still want to compare against.
      return;
    }

    const snapshot = (world.financeLoreSnapshot && typeof world.financeLoreSnapshot === 'object') ? world.financeLoreSnapshot : {};
    const toAdd = {};
    for(const [name, amt] of Object.entries(parsed)){
      const prev = snapshot[name];
      if(prev == null) toAdd[name] = amt;          // brand-new currency named in lore
      else if(amt > prev) toAdd[name] = amt - prev; // stated amount increased — add just the gap
      // amt <= prev: unchanged or decreased in the lore text -> intentionally a no-op
    }

    if(Object.keys(toAdd).length > 0){
      const freshPanel = await getPanel(world.id);
      const finCat = freshPanel.categories['Finances'];
      const finData = (finCat && finCat.data) || {};
      const kvUpdate = {};
      for(const [name, addAmt] of Object.entries(toAdd)){
        const existingRaw = finData[name];
        const existingMatch = existingRaw != null ? String(existingRaw).match(/-?\d[\d,]*\.?\d*/) : null;
        const existingBalance = existingMatch ? parseFloat(existingMatch[0].replace(/,/g, '')) : 0;
        const newBalance = existingBalance + addAmt;
        // Keep whatever unit text the lore used ("gold", "yen", ...) so the written value still
        // reads naturally, e.g. "620 gold" rather than a bare number with no unit.
        const unitMatch = String(kv[name]).match(/[a-zA-Z].*$/);
        const unitLabel = unitMatch ? unitMatch[0].trim() : name;
        kvUpdate[name] = `${newBalance} ${unitLabel}`;
      }
      mergePanelUpdate(freshPanel, { categories: { Finances: { kv: kvUpdate } } });
      await savePanel(world.id, freshPanel);
    }

    // Always refresh the snapshot to what lore says NOW, whether or not anything was added this
    // time, so the next save compares against the current text rather than a stale one.
    world.financeLoreSnapshot = parsed;
    await saveWorld(world);
  }catch(e){ console.warn('[finances lore mid-story update] failed', e); }
}

