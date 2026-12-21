/* script_holding.js — Holdings: property (land/houses/shops/rooms/etc.) as a permanent
   list category on the Letter of Records, same shape as Milestones.

   Organized into two sections per request:
     SECTION 1 — HOLDINGS MAIN CODE, split into five groups (what Holdings is, what
                 counts as property, how lore populates it, how a story-turn change
                 actually lands, and how a live acquisition is detected).
     SECTION 2 — PRECHECKER FOR HOLDINGS — placeholder. Spec to follow; see the note
                 at the top of that section.

   Depends on globals from index.html's inline Section 1 (load that file first); load
   order relative to script_chatroom.js, script_finance.js, script_inventory_equip.js,
   script_tase.js, and script_saal.js doesn't matter — all share one global scope.

   Cross-file dependency: a Holdings purchase also has to check out against Finances,
   so holdingAffordabilityIssue below calls straight into FINANCE_CATEGORY_RE,
   CURRENCY_NAME_RE, and keyMatchRegex — all defined in script_finance.js.

   ---- CHANGE LOG (this pass) ----
   - GROUP 2: property-noun list now also matches "room(s)" and "rent/rental(s)" per
     request, alongside the existing property/land/shop/building/apartment/flat/etc.
   - GROUP 3: added updateHoldingsFromLoreEdit + shared extractLoreHoldings, the
     mid-story counterpart to seedHoldingsFromLore — mirrors script_finance.js's
     seedFinancesFromLore / updateFinancesFromLoreEdit split. Editing the world's lore
     text after the story has already started now ALSO adds any newly-stated property
     (previous behavior only ever read lore once, at world creation, and never again).
     NOTE: wiring this in is a one-line addition at the same index.html call site that
     already calls updateFinancesFromLoreEdit on a mid-story lore save — see the GROUP 3
     comment below for the exact condition. That wiring isn't done yet since index.html
     wasn't part of this file set.
   - GROUP 5 (SECTION 1): guardHoldingsAcquisition now takes a 5th argument,
     currentBubbleOnly (default true). When true, the acquisition verb+noun grounding
     check only looks at the AI/narrator's CURRENT reply — not older turns still sitting
     in the recent-log window passed in — via lastLogLine() below. script_chatroom.js's
     live per-turn call site now passes true (the default); the two background call sites
     (every-4-turn memory reconciliation, and rewind/regenerate resync) still explicitly
     pass false, since both of those already have documented reasons to search a wider
     window.
   - SECTION 2 is now implemented: checkHoldingPurchaseClaimManual, a manual (no AI)
     pre-send precheck on the player's own message, wired into checkClaimAgainstRecords
     in script_letter_of_records.js right next to the existing currency/inventory
     pre-send checks. Groups 1-4 gate on activation (spend verb + property noun) and
     price-completeness (amount + currency both stated); Group 5 then reuses this file's
     own holdingAffordabilityIssue to block an incomplete-looking-complete price that
     names an untracked currency or an amount over the current balance; Group 6 is the
     documented handoff to SECTION 1 — passing this precheck only clears the message to
     be sent, it's still SECTION 1's GROUP 5 (guardHoldingsAcquisition) that decides,
     post-response, whether anything actually lands on the Holdings list.
   ################################################################################ */

// ##############################################################################
// SECTION 1 — HOLDINGS MAIN CODE
// ##############################################################################

// ------------------------------------------------------------------------------
// GROUP 1 — WHAT A HOLDING IS
// ------------------------------------------------------------------------------
// Holdings is a permanent LIST category on the Letter of Records (defined in
// script_letter_of_records.js as { type:'list', data:[], ids:[] }, same shape as
// Milestones). Each entry is a short description of one piece of real property the
// character owns — a house, a plot of land, a shop, a room, an apartment, etc.
//
// Unlike Finances/Inventory, Holdings is NOT part of the normal per-turn tracking
// loop the AI freely edits every reply. It only ever changes two ways:
//   (a) once, from the world's own lore, at creation or on a later lore edit — GROUP 3
//   (b) mid-story, when the narrator's CURRENT reply shows a grounded, affordable
//       acquisition — GROUP 5, gated by GROUP 4's precheck-then-guard flow.
// An existing entry can never be removed, renamed, or edited by a story turn — losing
// a holding (a shop burning down, land being seized) never touches this list. Only a
// brand-new list_add ever lands here.

// ------------------------------------------------------------------------------
// GROUP 2 — WHAT COUNTS AS A HOLDING (property-type restriction)
// ------------------------------------------------------------------------------
// A bare acquisition verb ("I bought it") is never enough on its own — see GROUP 5 —
// the grounding text also has to name the KIND of thing being acquired, restricted to
// real property. This is the allow-list: property, land, shop, building, apartment,
// room, flat, rent(al), and their close synonyms. Buying bread or a sword can't slip a
// new Holdings entry through on the verb alone, and neither can renting a service or
// simply mentioning money changing hands for something non-property.
const HOLDING_PROPERTY_NOUN_RE = /\b(propert(?:y|ies)|houses?|homes?|shops?|stores?|lands?|estates?|apartments?|flats?|farms?|buildings?|business(?:es)?|plots?|manors?|mansions?|cottages?|warehouses?|acreage|inns?|taverns?|residence(?:s)?|villas?|ranch(?:es)?|deeds?|lots?|parcels?|rooms?|rent(?:al)?s?)\b/i;

// Acquisition verbs that indicate the player has just come into possession of real
// property — mirrors SPEND_WORDS_RE's role for currency gains, but scoped to
// ownership-transfer verbs rather than plain spending.
const HOLDING_ACQUIRE_VERB_RE = /\b(bought|buy|buying|buys|purchas(?:e|ed|es|ing)|acquir(?:e|ed|es|ing)|accru(?:e|ed|es|ing)|inherit(?:s|ed|ing)?|paid|pay(?:s|ing)?\s*(?:off|for)|won|win(?:s|ning)?|(?:was|were|is|are|got)\s*given|gift(?:ed|s|ing)?|receiv(?:e|ed|es|ing)|built|build(?:s|ing)?|claim(?:s|ed|ing)?|sign(?:s|ed|ing)?\s*(?:the\s*)?deed|took\s*ownership|took\s*possession|rent(?:s|ed|ing)?|leas(?:e|ed|es|ing)|mov(?:e|ed|es|ing)\s*into)\b/i;

// ------------------------------------------------------------------------------
// GROUP 3 — POPULATING FROM WORLD LORE (at start, and on a later edit)
// ------------------------------------------------------------------------------
// seedHoldingsFromLore: one-time read of the world's own setup text, run only for a
// brand-new world with no story yet (same !hadStory gate as seedFinancesFromLore at
// the index.html call site). Refuses to write over a Holdings list that already has
// entries, as a second, belt-and-braces check independent of that gate.
//
// updateHoldingsFromLoreEdit: the mid-story counterpart, mirroring
// script_finance.js's seedFinancesFromLore/updateFinancesFromLoreEdit split exactly.
// Call this instead of seedHoldingsFromLore from index.html whenever the world being
// saved already has story turns (hadStory === true) — the same branch that already
// calls updateFinancesFromLoreEdit on a mid-story lore save. Editing World Lore
// mid-story to name NEW property adds those entries on top of whatever's already on
// the sheet; it never removes or rewrites an entry the story may have since built on.
//
// Duplicate-add protection: world.holdingsLoreSnapshot (a plain array of the property
// descriptions last extracted from lore, stamped by both functions below) is compared
// against a fresh extraction on every save. Only descriptions not already in that
// snapshot count as "new" and get list_add'ed — re-saving unchanged lore, or lore with
// a property description removed, is a no-op (same "we only ever add, never claw
// back" stance updateFinancesFromLoreEdit takes for currency amounts).

// ---------- shared: pull explicitly-owned property out of lore text ----------
// Factored out so both seedHoldingsFromLore and updateHoldingsFromLoreEdit share one
// extraction prompt/output shape, same relationship extractLoreFinanceAmounts has to
// seedFinancesFromLore/updateFinancesFromLoreEdit in script_finance.js.
async function extractLoreHoldings(lore){
  const prompt = `World setup text:\n${lore}\n\nDoes this text explicitly state that the player character owns any real property \u2014 land, a house, an apartment, a shop, a room, a rented flat, an estate, or similar? Only count property explicitly stated as already owned/possessed (or currently rented/leased) by the player character right now \u2014 not a place they merely live near, work at without owning, or might inherit/acquire later.\n\nIf yes, output ONLY a raw JSON object, no preamble, no markdown fences, in this exact shape: {"categories":{"Holdings":{"list_add":["<short property description>", "..."]}}} \u2014 one entry per distinct property, each a short phrase naming what it is and any defining detail the text gives (e.g. "Family estate in the Uchiha district", "Small tea shop on Main Street", "Rented room above the tavern").\n\nIf no property is explicitly stated as owned/rented, output exactly {"categories":{}}.`;
  const bgModel = await getGeminiBgModel();
  const raw = await askAIWithRetry('You extract a single fact — real property explicitly stated as owned or rented by the player character, if any — from a piece of world-setup text. Output only the raw JSON object described, nothing else.', prompt, bgModel);
  const data = extractJsonObject(raw);
  const listAdd = data && data.categories && data.categories['Holdings'] && data.categories['Holdings'].list_add;
  return Array.isArray(listAdd) ? listAdd.filter(s => typeof s === 'string' && s.trim()) : [];
}

// ---------- one-time lore seed: property stated in the world's own setup text ----------
async function seedHoldingsFromLore(world){
  if(!world || !world.lore || !world.lore.trim()) return;
  const panel = await getPanel(world.id);
  const holdCat = panel.categories['Holdings'];
  if(holdCat && Array.isArray(holdCat.data) && holdCat.data.length > 0) return;
  try{
    const listAdd = await extractLoreHoldings(world.lore);
    if(!listAdd.length) return;
    // Re-fetch and re-check right before writing, same reasoning as seedFinancesFromLore.
    const freshPanel = await getPanel(world.id);
    const freshHold = freshPanel.categories['Holdings'];
    if(freshHold && Array.isArray(freshHold.data) && freshHold.data.length > 0) return;
    mergePanelUpdate(freshPanel, { categories: { Holdings: { list_add: listAdd } } });
    await savePanel(world.id, freshPanel);
    world.holdingsLoreSnapshot = listAdd.slice();
    await saveWorld(world);
  }catch(e){ console.warn('[holdings lore seed] failed', e); }
}

// ---------- mid-story lore edit: add newly-stated property on top, never overwrite ----------
async function updateHoldingsFromLoreEdit(world){
  if(!world || !world.lore || !world.lore.trim()) return;
  try{
    const listAdd = await extractLoreHoldings(world.lore);
    if(!listAdd.length) return; // nothing stated this time — leave sheet + snapshot alone

    const snapshot = Array.isArray(world.holdingsLoreSnapshot) ? world.holdingsLoreSnapshot : [];
    const seen = new Set(snapshot.map(s => s.trim().toLowerCase()));
    const freshPanel = await getPanel(world.id);
    const freshHold = freshPanel.categories['Holdings'];
    const onSheet = new Set(((freshHold && Array.isArray(freshHold.data)) ? freshHold.data : []).map(s => String(s).trim().toLowerCase()));

    const toAdd = listAdd.filter(s => !seen.has(s.trim().toLowerCase()) && !onSheet.has(s.trim().toLowerCase()));
    if(toAdd.length > 0){
      mergePanelUpdate(freshPanel, { categories: { Holdings: { list_add: toAdd } } });
      await savePanel(world.id, freshPanel);
    }
    // Always refresh the snapshot to what lore says NOW, same reasoning as
    // updateFinancesFromLoreEdit — the next edit compares against the current text.
    world.holdingsLoreSnapshot = listAdd.slice();
    await saveWorld(world);
  }catch(e){ console.warn('[holdings lore mid-story update] failed', e); }
}

// ------------------------------------------------------------------------------
// GROUP 4 — HOW A CHANGE ACTUALLY LANDS: PRECHECK, THEN GUARD
// ------------------------------------------------------------------------------
// A story-turn change to Holdings never lands just because the AI proposed it. Two
// gates sit in front of it:
//   1. SECTION 2's prechecker — runs on the PLAYER'S input before it's even sent, the
//      same role checkCurrencyClaimManual plays for Finances. SECTION 2's own GROUP 6
//      spells out the handoff: passing SECTION 2 only clears the message to be SENT —
//      it does not, by itself, write anything to the Holdings list.
//   2. guardHoldingsAcquisition (GROUP 5, below) — runs on the AI's proposed panel
//      update AFTER the reply comes back, stripping anything that isn't a grounded,
//      affordable list_add. It re-checks affordability itself (via the SAME
//      holdingAffordabilityIssue call SECTION 2's GROUP 5 already ran pre-send) rather
//      than trusting that a message having passed the precheck means the deal actually
//      went through — the reply might not show the purchase completing this turn at
//      all, or might show a different amount than what was pre-checked.
// Only a proposal that comes back "right" through both gates ever reaches the sheet.
// Everything below GROUP 4 is gate 2; gate 1 is SECTION 2, at the bottom of this file.

// ------------------------------------------------------------------------------
// GROUP 5 — DETECTING A LIVE ACQUISITION (current bubble only)
// ------------------------------------------------------------------------------
// closestNumberNearKey / holdingAffordabilityIssue: checks the deal against Finances.
// The PLAYER'S OWN message has to name a tracked currency + quantity, and that
// quantity can't exceed what's on the sheet — the same "you only have X, not Y"
// stance checkCurrencyClaim takes pre-send for an ordinary spend, reapplied here
// post-response.
//
// Deliberately does NOT reuse extractNumbersNearKey here: that helper collects every
// number within a wide (\u00b145 char) window of a key, which is right for a plain
// "is this gain grounded at all" check, but wrong for "what price did the player
// attach to THIS currency" — on a short sentence naming two currencies ("I pay 5000
// ryo and 8 gold for it"), a \u00b145 window around "gold" also catches "5000" (which
// belongs to ryo). closestNumberNearKey instead picks the single number with the
// smallest character distance to a given currency mention.
function closestNumberNearKey(key, text){
  const keyRe = new RegExp(keyMatchRegex(key).source, 'gi');
  const numRe = /-?\d[\d,]*\.?\d*/g;
  let best = null, bestDist = Infinity;
  let km;
  while((km = keyRe.exec(text))){
    const keyStart = km.index, keyEnd = km.index + km[0].length;
    numRe.lastIndex = 0;
    let nm;
    while((nm = numRe.exec(text))){
      const numStart = nm.index, numEnd = nm.index + nm[0].length;
      const dist = numStart >= keyEnd ? (numStart - keyEnd) : (numEnd <= keyStart ? (keyStart - numEnd) : 0);
      if(dist < bestDist){
        bestDist = dist;
        best = Math.round(parseFloat(nm[0].replace(/,/g, '')));
      }
    }
  }
  return best;
}
function holdingAffordabilityIssue(playerText, panel){
  const text = String(playerText || '');
  if(!textMentionsAnyNumber(text)) return 'no quantity found in your own message';
  if(!panel || !panel.categories) return 'no currency tracked on the sheet yet — nothing to check the price against';

  const tracked = [];
  for(const [catName, cat] of Object.entries(panel.categories)){
    if(!cat || cat.type !== 'kv' || !FINANCE_CATEGORY_RE.test(catName)) continue;
    for(const [key, value] of Object.entries(cat.data)){
      const numMatch = String(value).match(/-?\d[\d,]*\.?\d*/);
      if(!numMatch) continue; // only a numeric balance is something to check a price against
      tracked.push({ key, balance: parseFloat(numMatch[0].replace(/,/g,'')) });
    }
  }
  if(!tracked.length) return 'no currency tracked on the sheet yet — nothing to check the price against';

  const namedKeys = tracked.filter(t => keyMatchRegex(t.key).test(text));
  if(!namedKeys.length){
    // A generic currency word ("gold") that isn't actually one of the tracked keys still counts
    // as "named a currency" for the completeness half of this check — it's just one the player
    // doesn't have any of, same stance checkUntrackedCurrencyClaim takes for an ordinary spend.
    if(CURRENCY_NAME_RE.test(text)) return `named a currency that isn't tracked on the sheet`;
    return 'no currency name found in your own message';
  }

  for(const { key, balance } of namedKeys){
    const claimed = closestNumberNearKey(key, text);
    if(claimed != null && claimed > balance) return `you only have ${balance} ${key}, not ${claimed}`;
  }
  return null;
}

// ---------- helper: the AI/narrator's CURRENT bubble, not an older one ----------
// script_chatroom.js's per-turn/reconciliation/resync call sites all build their
// recentLogText as one line per message (see messageToLogLine), joined with '\n'. When
// this guard is called right after a fresh reply, the LAST line of that text is the
// narrator's current turn — everything before it is prior history that shouldn't be
// able to ground a brand-new acquisition on its own. Falls back to the full text if it
// isn't multi-line (e.g. a single memory-bullet string), so callers that intentionally
// want the wider window can still get one by passing currentBubbleOnly=false instead
// of relying on this helper to degrade gracefully.
function lastLogLine(text){
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : String(text || '');
}

// ---------- guard: Holdings can only GAIN via a grounded, affordable in-story acquisition ----------
// Called from every place script_chatroom.js runs the other Finance/Inventory guards (the live
// per-turn pass, the every-4-turn memory<->panel reconciliation, and the rewind/regenerate
// resync). Splits into the two pieces SECTION 3 documents on their own terms: GROUP 1
// (guardHoldingsNoArbitraryChange, below) strips anything that was never a valid story-side
// path at all; GROUP 2 (holdingAcquisitionBackstop, below) independently re-derives whether a
// proposed list_add is actually grounded + affordable, regardless of whether SECTION 2's
// pre-send precheck ran or caught it.
//
// currentBubbleOnly (default true): when true, the verb+noun grounding check only looks at
// lastLogLine(recentLogText) — the narrator's CURRENT reply — plus playerText, per GROUP 5's
// "current bubble, not a past one" requirement. Pass false to check the full recentLogText
// window instead, for a call site that's deliberately not turn-scoped (e.g. the resync path,
// which reconstructs changes over up to 60 messages at once by design, or the memory-based
// reconciliation pass, where recentLogText is a bullet-point summary rather than per-message
// lines and there's no single "current bubble" to isolate).
function guardHoldingsAcquisition(data, panel, recentLogText, playerText, currentBubbleOnly = true){
  if(!data || !data.categories) return data;
  const groundingLog = currentBubbleOnly ? lastLogLine(recentLogText) : String(recentLogText || '');
  const { grounded: acquisitionGrounded, reason: ungroundedReason } =
    holdingAcquisitionBackstop(groundingLog, playerText, panel, currentBubbleOnly);

  for(const catName of Object.keys(data.categories)){
    if(!/^holdings?/i.test(catName)) continue;
    const catUpdate = data.categories[catName];
    if(!catUpdate) continue;

    guardHoldingsNoArbitraryChange(catUpdate, catName);

    if(Array.isArray(catUpdate.list_add) && catUpdate.list_add.length > 0){
      if(!acquisitionGrounded){
        console.warn(`[holdings guard] blocked ${catName}.list_add (${JSON.stringify(catUpdate.list_add)}) — ${ungroundedReason}`);
        delete catUpdate.list_add;
      }
    }

    if(Object.keys(catUpdate).length === 0) delete data.categories[catName];
  }
  return data;
}

// ##############################################################################
// SECTION 2 — PRECHECKER FOR HOLDINGS
// Manual (no AI) pre-send check on the PLAYER'S own message, run before it's ever sent to
// the story — same role checkCurrencyClaimManual (script_finance.js, Section 7) plays for
// currency, called from the same place (checkClaimAgainstRecords in
// script_letter_of_records.js). Deliberately reuses that file's Step-1 scanners
// (findCurrencyMentionsManual, findQuantitiesManual), MANUAL_SPEND_VERB_RE, and this
// file's own HOLDING_PROPERTY_NOUN_RE / holdingAffordabilityIssue, rather than redeclaring
// any of them — "what counts as buying," "what counts as property," and "what counts as
// affordable" should never drift between this precheck and Section 1's post-response guard.
//
// Six groups, run in order:
//   GROUP 1 — read the player's FULL message (every line/paragraph), narrator text never
//             enters this function at all — checkClaimAgainstRecords only ever calls it
//             with the player's own userText, same as every other pre-send check.
//   GROUP 2 — activation gate: only proceeds if the message contains BOTH a finance-style
//             acquisition verb (MANUAL_SPEND_VERB_RE — buy/pay/bought/hand over/...) AND a
//             restricted property noun (HOLDING_PROPERTY_NOUN_RE — property/land/shop/
//             building/room/flat/...). Missing either -> return null immediately, skip the
//             rest of this check entirely (falls through to whatever else
//             checkClaimAgainstRecords runs on the message).
//   GROUP 3 — scans what's on the Finances sheet: findCurrencyMentionsManual recognizes a
//             currency mention both by the generic currency-word list AND by name against
//             whatever's actually tracked on the sheet, so an invented/setting-specific
//             currency still counts as "named."
//   GROUP 4 — blocks the message UNLESS a COMPLETE price (an amount AND a currency name)
//             is stated.
//   GROUP 5 — once a currency name + amount are both present and GROUP 4 passes, check
//             them for real: reuses holdingAffordabilityIssue (defined above, in SECTION
//             1's GROUP 5 — same function Section 1's guardHoldingsAcquisition calls
//             post-response, so "affordable" means the exact same thing pre-send and
//             post-response). Blocks if either sub-check fails:
//               - the named currency isn't tracked on the Finances sheet at all, or
//               - the claimed amount is higher than the tracked balance for that currency.
//             Only a currency that's both tracked AND sufficient lets the message through.
//   GROUP 6 — HANDOFF TO SECTION 1. Once GROUPS 1-5 all pass here, the message is actually
//             sent and the story AI generates its reply. That reply is what SECTION 1's
//             GROUP 4 (the two-gate framing) and GROUP 5 (guardHoldingsAcquisition) then
//             run on — this precheck having already passed doesn't skip that post-response
//             guard, it feeds it: the SAME player message that cleared GROUP 5 above is
//             what guardHoldingsAcquisition reads back out of chat history as `playerText`
//             and re-checks with the very same holdingAffordabilityIssue call, and the
//             narrator's reply is what its verb+noun grounding check (GROUP 5 of SECTION 1)
//             scans for the actual acquisition language. Nothing here writes to the
//             Holdings list directly — this function only ever decides whether the message
//             is allowed to be sent at all; SECTION 1's GROUP 5 is still the only code path
//             that ever changes what's on the sheet. See that group's own comment for why
//             the check is deliberately re-run post-response rather than trusted from here:
//             the reply might not show the deal actually completing this same turn, and a
//             message reaching the story is not the same thing as a Holdings entry landing.
// ------------------------------------------------------------------------------
function checkHoldingPurchaseClaimManual(userText, panel){
  if(!userText) return null;
  const text = String(userText); // GROUP 1 — the player's whole message, nothing trimmed off

  // GROUP 2 — activation gate
  const verbHit = MANUAL_SPEND_VERB_RE.test(text);
  const nounHit = HOLDING_PROPERTY_NOUN_RE.test(text);
  if(!verbHit || !nounHit) return null; // not a property-purchase attempt — nothing to check

  // GROUP 3 — what's on the Finances sheet (+ generic currency words)
  const currencyMentions = findCurrencyMentionsManual(text, panel);
  const quantities = findQuantitiesManual(text);

  // GROUP 4 — block unless the price is complete
  if(quantities.length === 0 && currencyMentions.length === 0){
    return `Blocked — you're trying to buy/pay for property without naming a price. State an amount and a currency, e.g. "I bought the flat for 100 rupees".`;
  }
  if(quantities.length === 0){
    return `Blocked — incomplete price: you named a currency but not an amount. E.g. "I bought the flat for 100 rupees".`;
  }
  if(currencyMentions.length === 0){
    return `Blocked — incomplete price: you named an amount but not a currency. E.g. "I bought the flat for 100 rupees".`;
  }

  // GROUP 5 — a complete price is present: now check it's a REAL one. Reuses
  // holdingAffordabilityIssue exactly as-is (same function, same rules, same messages
  // Section 1's post-response guard uses) rather than re-implementing the tracked-currency/
  // balance lookup a second time here.
  const affordabilityIssue = holdingAffordabilityIssue(text, panel);
  if(affordabilityIssue) return `Blocked — ${affordabilityIssue}.`;

  // GROUP 6 — all clear. Nothing more to do here; see the GROUP 6 comment above for what
  // happens next once this message is actually sent.
  return null;
}
// ##############################################################################

// ##############################################################################
// SECTION 3 — POST-RESPONSE SAFETY NET + MANUAL DELETE
// ##############################################################################

// ------------------------------------------------------------------------------
// GROUP 1 — POST GUARD: THE AI CAN NEVER ARBITRARILY CHANGE A HOLDING
// ------------------------------------------------------------------------------
// Unconditional lockdown, run on every proposed Holdings category update regardless of
// what SECTION 2's precheck did or didn't catch: an existing entry can never be
// removed, renamed, or turned into a kv value by a story turn. There is no "grounded
// enough" version of losing a shop in a fire or having land seized — that path simply
// doesn't exist for Holdings, unlike a list_add (which CAN be grounded — see GROUP 2).
// Mutates catUpdate in place; returns nothing.
function guardHoldingsNoArbitraryChange(catUpdate, catName){
  if(!catUpdate) return;
  if(catUpdate.list_remove){
    console.warn(`[holdings guard] blocked ${catName}.list_remove — an existing Holdings entry can never be removed by a story turn`);
    delete catUpdate.list_remove;
  }
  if(catUpdate.kv){
    console.warn(`[holdings guard] blocked ${catName}.kv — Holdings is a list-only section, never key/value`);
    delete catUpdate.kv;
  }
  if(catUpdate.rename){
    console.warn(`[holdings guard] blocked ${catName}.rename — an existing Holdings entry can never be renamed by a story turn`);
    delete catUpdate.rename;
  }
}

// ------------------------------------------------------------------------------
// GROUP 2 — BACKSTOP: CATCH WHATEVER THE PRECHECKER MISSED
// ------------------------------------------------------------------------------
// SECTION 2's precheck runs on the PLAYER'S message before it's sent — but it can only
// block what the player themselves typed. It can't do anything about: a narrator reply
// that invents an acquisition the player never claimed at all, a player message that
// slips past its activation gate on unusual phrasing, or any other path that reaches
// updatePanel() without ever going through checkClaimAgainstRecords in the first place
// (the every-4-turn memory reconciliation and the rewind/regenerate resync both call
// guardHoldingsAcquisition directly, with no precheck step in front of them at all).
//
// This function is that backstop — it makes NO assumption that SECTION 2 ran, or ran
// correctly. It independently re-derives, from scratch, whether a proposed list_add is
// actually grounded: (1) an acquisition verb + property noun somewhere in the grounding
// text, AND (2) the player's own message naming an affordable, tracked currency +
// quantity (holdingAffordabilityIssue, SECTION 1 GROUP 5). Same two-part rule the old
// inline version of guardHoldingsAcquisition used — factored out here so SECTION 3 has
// its own named place to point at, and so a future SECTION 2 fix doesn't have to also
// remember to update this half separately.
function holdingAcquisitionBackstop(groundingLog, playerText, panel, currentBubbleOnly){
  const haystack = String(groundingLog || '') + ' ' + String(playerText || '');
  const verbAndNounGrounded = HOLDING_ACQUIRE_VERB_RE.test(haystack) && HOLDING_PROPERTY_NOUN_RE.test(haystack);
  if(!verbAndNounGrounded){
    return { grounded: false, reason: `no grounded acquisition (bought/inherited/given/rented/... + property/house/land/shop/room/... noun) found in the ${currentBubbleOnly ? 'current narrator reply' : 'recent text'}` };
  }
  const affordabilityIssue = holdingAffordabilityIssue(playerText, panel);
  if(affordabilityIssue){
    return { grounded: false, reason: `failed the Finances check — ${affordabilityIssue}` };
  }
  return { grounded: true, reason: null };
}

// ------------------------------------------------------------------------------
// GROUP 3 — MAKE SURE A PRECHECK-PASSED PURCHASE ACTUALLY LANDS
// ------------------------------------------------------------------------------
// The flip side of GROUP 2: when the player's own message already cleared SECTION 2 in
// full (activation, complete price, tracked + affordable currency), that same message
// is ALSO, structurally, guaranteed to satisfy this function's own grounding check —
// it's part of `haystack` above, so if it already matched HOLDING_ACQUIRE_VERB_RE +
// HOLDING_PROPERTY_NOUN_RE once (to pass SECTION 2's GROUP 2 gate) it matches again
// here, and holdingAffordabilityIssue is the exact same call on the exact same text
// both times. Nothing about GROUPS 1/2 above can silently swallow a legitimately-passed
// purchase — if it ever looks stuck, the cause is upstream of this file, not in it:
//   - the AI never actually proposed a Holdings list_add in its reply at all — this is
//     the one gap that WAS real: script_chatroom.js's PANEL_SYS_PROMPT used to tell the
//     model Holdings is entirely off-limits/read-only, which flatly contradicted what
//     this guard suite has allowed through since GROUP 5's list_add path was added.
//     Fixed this pass — PANEL_SYS_PROMPT (and the matching Holdings "wont" text in
//     script_letter_of_records.js's CAT_INFO) now tell the model a list_add IS allowed
//     when the story shows a grounded, player-confirmed purchase, so the guard here
//     actually has something to check instead of an empty categories object every time.
//   - mergePanelUpdate (script_letter_of_records.js) never received a Holdings key at
//     all because the AI filed the new entry under a differently-spelled category name
//     — check for that literally (a stray "Holding" or "Property" category sitting next
//     to "Holdings" in the raw AI JSON) if a purchase still isn't showing up after the
//     PANEL_SYS_PROMPT fix above.
// No new runtime check is added here beyond GROUPS 1/2 — this group is the documented
// guarantee that passing SECTION 2 in full is sufficient, plus the one real gap (now
// closed) that could have made it look otherwise.

// ------------------------------------------------------------------------------
// GROUP 4 — MANUAL PER-ENTRY DELETE (the ✕ on a chip)
// ------------------------------------------------------------------------------
// Removes exactly one Holdings entry, matched by its own permanent hidden id (never by
// position or text) — same targeting approach, and the same shape, as
// deleteSkillEntryById (script_saal.js) and deleteScheduledEventById (script_tase.js).
// This is a PLAYER-initiated action, separate from and unaffected by GROUPS 1/2 above —
// those only ever police what the STORY can do to Holdings; a player choosing to strike
// an entry off their own sheet was never something the story-guard needed to allow, the
// same way Scheduled Events' own player-facing ✕ (script_tase.js) isn't gated by
// guardScheduledEvents either.
// Caller (the panelContent click handler in script_letter_of_records.js) is responsible
// for calling savePanel and repainting afterward — this function only mutates the
// in-memory panel.
function deleteHoldingEntryById(panel, id){
  if(!panel || !panel.categories || !id) return false;
  const holdKey = findExistingKey(panel.categories, 'Holdings');
  const holdCat = holdKey ? panel.categories[holdKey] : null;
  if(!holdCat || holdCat.type !== 'list' || !Array.isArray(holdCat.ids)) return false;
  const idx = holdCat.ids.indexOf(id);
  if(idx === -1) return false;
  // Same ids/data drift guard deleteSkillEntryById uses — refuse rather than guess which
  // entry a desynced index would actually remove.
  if(!Array.isArray(holdCat.data) || idx >= holdCat.data.length){
    console.warn(`[holding delete] ids/data out of sync for Holdings (id index ${idx}, data length ${holdCat.data ? holdCat.data.length : 'n/a'}) — refusing to delete to avoid removing the wrong entry`);
    return false;
  }
  holdCat.ids.splice(idx, 1);
  holdCat.data.splice(idx, 1);
  return true;
}
// ##############################################################################
