/* script_tase.js — Timeline and Scheduled Events: the deterministic guards
   that keep those two sections of the Letter of Records honest.

   This is one quarter of what used to be a single script_letter_of_records.js,
   later split out into this file (Timeline + Scheduled Events) and three
   siblings: script_finance.js (Finances), script_inventory_equip.js
   (Inventory/Equip Box), and script_saal.js (Skills & Abilities/Learning) —
   split so each pair of sections can be read and edited independently of the
   others. Depends on globals from index.html's inline Section 1 (load that
   file first); load order relative to script_chatroom.js, script_finance.js,
   script_inventory_equip.js, and script_saal.js doesn't matter — all share one
   global scope.

   The data model/schema, merge engine, panel rendering, pre-send claim checks, and the
   Relationships short-label helper all live in script_chatroom.js, which calls many
   functions defined here (guardTimelineDay, guardScheduledEvents, etc.) from its own
   schema/migration/merge-pipeline code.

   STOPWORDS (defined in the Timeline section below) is relied on by the near-duplicate-
   entry check in script_chatroom.js's mergePanelUpdate. Safe across the file split
   since all files share one global scope and are loaded together.

   Organized into 2 numbered sections below, in this order:
     1. PRECHECKER          — Groups 1-10: keyword-gated pre-claim check on the
                              player's own message. If triggered, a dedicated AI
                              call normalizes vague time language into explicit
                              digit form (Group 4), a manual pass sizes any
                              day-level skip from that normalized text (Groups
                              5-6), and manual checks against Current Day and
                              the Scheduled Events list block the send outright
                              if it tries to move backward or skip past/before
                              a scheduled event (Groups 7-10).
     2. SCHEDULE EVENTS     — the dated-entry add/remove guard, the manual "system
                              bro" add UI, and lore-seeding for events already
                              stated in a world's setup text. (Not the player-
                              facing "world/timeline lore" display section —
                              that lives elsewhere, outside this file.)

   Skills & Abilities and Learning — the permanent-record and in-progress-percentage
   sections that used to sit alongside these — now live in script_saal.js.

   Order is for readability only — every top-level binding is a function
   declaration or a plain const assigned at load time, so nothing above is
   order-sensitive at runtime.
   ################################################################################ */


// ################################################################################
// SECTION 1 — PRECHECKER (Groups 1-10, all of it — see Group headers below)
// A standalone, Timeline-only pre-claim check, separate from the background
// "letter of records" pass (updatePanel). Fully self-contained — nothing else in
// this file depends on it, and it depends on nothing else in this file. Its
// output feeds the story-send handler directly: a non-null block reason from
// timelinePrecheckRun (the orchestrator at the bottom of this section) refuses
// the send. The older deterministic day-advancement guard (time-skip regex
// scan, "Day N — desc" parsing, narration verification, the Current Day guard
// itself) has been removed at the user's request.
// ################################################################################

// ---- Group 1: read the player's own message only ----
// Manual, deterministic, every turn. Never the narration (Story:/System: lines) —
// only what the player themselves typed. No AI in this step.
function getPlayerInputText(playerMessage){
  return String(playerMessage || '');
}

// ---- Group 2: detect time-related words ----
// No AI — a plain keyword scan for anything that could plausibly describe a time skip.
const TIMELINE_KEYWORD_RE = /\b(day|days|date|week|weeks|month|months|year|years|yesterday|tomorrow|tonight|night|nights|morning|mornings|afternoon|evening|evenings|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i;

// ---- Group 3: gate — only activate AI if Group 2 actually found something ----
// No match -> skip entirely, the message passes through untouched, no AI call made.
function timelinePrecheckNeeded(playerMessage){
  return TIMELINE_KEYWORD_RE.test(getPlayerInputText(playerMessage));
}

// ---- Group 4: AI simplification (only runs if Group 3 says so) ----
// A dedicated, separate AI call — not the background updatePanel pass. Rewords
// the player's own message's time language into explicit/digit form (e.g. "a
// couple days" -> "2 days"). Never decides the day number itself, only reshapes
// wording. Its output feeds into Group 5.
const TIMELINE_NORMALIZE_SYS_PROMPT = `You reword a single roleplay player message, changing ONLY vague or implied time-skip language into explicit digit form. Do not change anything else about the message — keep every other word, sentence, and detail exactly as written, including tone and phrasing.

Examples: "a couple days" -> "2 days", "a few days from now" -> "3 days", "next week" -> "7 days", "a month" -> "30 days", "next month" -> "30 days". Phrases that don't cross a day boundary (e.g. "this afternoon", "tonight", "in an hour") are left exactly as written — do not invent a day count for them.

If the message has no time-skip language at all, output it completely unchanged.

Output ONLY the reworded message text, nothing else — no prose, no markdown fences, no explanation, no quotation marks around it.`;

// Deliberately doesn't defer to getGeminiBgModel()/the single Settings dropdown here — same
// reasoning as readClaimsFromInput in script_letter_of_records.js: this gates whether a message
// can be sent at all, so it tries BOTH allowed lite background models in order (3.5 Flash Lite
// first, then 3.1 Flash Lite as a fallback) before giving up, never the main/story model. Each
// already gets its own internal retry from askAIWithRetry, so a genuinely down/rate-limited
// model doesn't block a message the player was actually right about.
async function timelinePrecheckNormalize(playerMessage){
  const text = getPlayerInputText(playerMessage);
  const prompt = `Player message:\n${text}`;
  let lastErr;
  for(const model of ALLOWED_BG_MODELS){
    try{
      const raw = await askAIWithRetry(TIMELINE_NORMALIZE_SYS_PROMPT, prompt, model);
      return (raw && raw.trim()) ? raw.trim() : text;
    }catch(e){ lastErr = e; }
  }
  console.error('[timeline precheck normalize] both background models failed', lastErr);
  throw lastErr;
}

// ---- Group 5: organize the normalized text and find the skip intent ----
// Manual, no AI. Simple digit-based parse only: the AI already converted words
// to numbers in Group 4, so this doesn't need word-number maps or countdown-
// phrase detection — just reads what the AI already made explicit.
const NORMALIZED_SKIP_RE = /\b(\d+)\s*(day|days|week|weeks|month|months)\b/gi;
function timelinePrecheckAssessSkip(normalizedText){
  const text = String(normalizedText || '');
  let total = 0;
  let m;
  NORMALIZED_SKIP_RE.lastIndex = 0;
  while((m = NORMALIZED_SKIP_RE.exec(text))){
    const n = parseInt(m[1], 10);
    const unit = m[2].toLowerCase();
    total += unit.startsWith('month') ? n * 30 : unit.startsWith('week') ? n * 7 : n;
  }
  return total;
}

// ---- Group 6: within-a-day skips need no further checking ----
// If nothing in the normalized text resolves to an actual day-level skip (0
// days), the player's intent never crosses a day boundary (e.g. "this
// afternoon", "in an hour") — let it pass with no further checking.
function timelinePrecheckIntent(normalizedText){
  const days = timelinePrecheckAssessSkip(normalizedText);
  return { days, withinDay: days === 0 };
}

// ---- Groups 7-10: the actual blocking checks ----
// Deterministic, no AI. Runs after Groups 4-6 above have already run for this
// turn. This is what actually stops a message from reaching the story AI: if a
// check below returns a reason string, the send is refused and that reason is
// shown to the player — the message never leaves the input box, no AI call is
// made.
//
// Assumptions made turning the spec into code (flag these back if wrong):
//  - Group 8 blocks an explicit "today is day N" claim that doesn't match the
//    tracked Current Day. Day numbers only — no weekday names are tracked or
//    checked anywhere on the sheet.
//  - Group 10's "exaggerated distance" check only fires when the normalized
//    text states an explicit "N days away/after" gap to an event that doesn't
//    match that event's real distance from today.

// ---- Group 7: holds current date/day ----
// Manual, deterministic. Current Day is already tracked on the panel
// (CURRENT_DAY_KEY_RE, read the same way guardScheduledEvents does elsewhere in
// this file).
function timelinePrecheckGetCurrentDay(panel){
  let currentDay = 1;
  for(const cat of Object.values((panel && panel.categories) || {})){
    if(cat.type !== 'kv') continue;
    for(const [k, v] of Object.entries(cat.data)){
      if(!CURRENT_DAY_KEY_RE.test(k)) continue;
      const n = parseInt(String(v).replace(/[^\d]/g,''), 10);
      if(!isNaN(n)) currentDay = n;
    }
  }
  return currentDay;
}
// ---- Step 8: block any attempt to redefine "today" away from the tracked day ----
// Looks for the player explicitly asserting what day it is, in digit form
// ("today is day 3"), and blocks if it doesn't match the real Current Day.
// Weekday names are not tracked anywhere on the sheet — day numbers only.
const TODAY_DAY_CLAIM_RE = /\btoday\s+is\s+day\s*(\d+)\b/i;
function timelinePrecheckDetectBackwardClaim(playerMessage, currentDay){
  const text = getPlayerInputText(playerMessage);
  const dayMatch = TODAY_DAY_CLAIM_RE.exec(text);
  if(dayMatch){
    const claimed = parseInt(dayMatch[1], 10);
    if(claimed !== currentDay){
      return `Blocked: you said "today is day ${claimed}", but the story is on day ${currentDay}. Today's day can't be redeclared.`;
    }
  }
  return null;
}

// ---- Group 9: holds the Scheduled Events list ----
// Manual, deterministic. Reuses the same "Day N — desc" parsing the rest of
// this file relies on (parseDayEntry), so an entry only counts here if it's in
// the exact shape the system already trusts elsewhere.
function timelinePrecheckGetScheduledEvents(panel){
  const key = findExistingKey((panel && panel.categories) || {}, 'Scheduled Events');
  const cat = key ? panel.categories[key] : null;
  const list = (cat && cat.type === 'list') ? (cat.data || []) : [];
  return list.map(entry => ({ raw: entry, parsed: parseDayEntry(entry) })).filter(e => e.parsed);
}

// ---- Group 10: block skipping past a scheduled event, or misstating the gap to one ----
const EVENT_DISTANCE_CLAIM_RE = /\b(\d+)\s*days?\s*(?:away|after|from now|later)\b/i;
function timelinePrecheckDetectEventViolation(normalizedText, currentDay, skipDays, scheduledEvents){
  if(!scheduledEvents.length) return null;
  const targetDay = currentDay + skipDays;
  // Nearest not-yet-reached event — the earliest Day N still ahead of (or equal
  // to) today, since that's the soonest boundary a skip could illegally cross.
  const upcoming = scheduledEvents
    .filter(e => e.parsed.day >= currentDay)
    .sort((a, b) => a.parsed.day - b.parsed.day)[0];
  if(upcoming && targetDay > upcoming.parsed.day){
    return `Blocked: that skip would land on day ${targetDay}, past "${upcoming.raw}" on day ${upcoming.parsed.day}. You can skip up to day ${upcoming.parsed.day}, not beyond it.`;
  }
  // Also block skipping BACK onto or before an event's day once it's already past.
  const alreadyPast = scheduledEvents.find(e => e.parsed.day < currentDay && targetDay <= e.parsed.day);
  if(alreadyPast){
    return `Blocked: that would move the story back to day ${targetDay}, at or before "${alreadyPast.raw}" (day ${alreadyPast.parsed.day}), which has already happened.`;
  }
  // Distance-claim mismatch: player states a specific "N days away/after" gap to
  // an event that doesn't match its real distance from today.
  const distMatch = EVENT_DISTANCE_CLAIM_RE.exec(normalizedText || '');
  if(distMatch && upcoming){
    const claimedGap = parseInt(distMatch[1], 10);
    const realGap = upcoming.parsed.day - currentDay;
    if(claimedGap !== realGap){
      const label = upcoming.raw.includes('—') ? upcoming.raw.split('—')[1].trim() : upcoming.raw;
      return `Blocked: you said "${label}" is ${claimedGap} days away, but day ${upcoming.parsed.day} is actually ${realGap} day(s) from today (day ${currentDay}).`;
    }
  }
  return null;
}

// ---- Orchestrator: Groups 1-10 end to end ----
// Call this from the input-box send handler, right before the message would go
// to the story AI. A non-null return is the block reason to show the player —
// refuse the send, no AI call happens, nothing gets sent.
async function timelinePrecheckRun(playerMessage, panel){
  if(!timelinePrecheckNeeded(playerMessage)) return null; // Groups 2-3: no timeline keywords, let it pass untouched
  let normalizedText;
  try{
    normalizedText = await timelinePrecheckNormalize(playerMessage); // Group 4
  }catch(e){
    // Both background models failed — block by default rather than silently letting an
    // unscanned time-skip claim through (same reasoning checkClaimAgainstRecords already
    // uses in script_letter_of_records.js when its own AI read step fails).
    return "Couldn't check this message's time-skip language (background model unavailable) — check your connection/API key and try again.";
  }
  const { days, withinDay } = timelinePrecheckIntent(normalizedText); // Groups 5-6
  if(withinDay) return null; // Group 6: no day boundary crossed, let it pass

  const currentDay = timelinePrecheckGetCurrentDay(panel); // Group 7
  const backwardReason = timelinePrecheckDetectBackwardClaim(playerMessage, currentDay); // Group 8
  if(backwardReason) return backwardReason;

  const scheduledEvents = timelinePrecheckGetScheduledEvents(panel); // Group 9
  const eventReason = timelinePrecheckDetectEventViolation(normalizedText, currentDay, days, scheduledEvents); // Group 10
  if(eventReason) return eventReason;

  return null; // nothing blocked — safe to send
}


// ################################################################################
// SECTION 2 — SCHEDULE EVENTS
// Add/remove guard for dated entries (permanent once added, only ever removable once
// their day has arrived AND the log shows them resolved), the manual "system bro"
// add UI, lore-seeding for events already stated in a world's own setup text, (TL-9)
// lore-seeding for the World/Timeline Name/Starting Condition info block that sits
// above "Day N" in the Timeline section itself, and two Timeline post-guards run on
// the AI's own proposed panel update: (TL-10, Group 5) blocking the story from
// rewriting the lore-seeded World/Timeline Name/Starting Condition fields once set,
// and (TL-11, Group 6) blocking Current Day from moving backward or skipping past a
// Scheduled Event — the same protection prechecker Groups 8/10 give the player's own
// message, applied here to the story's own reply too.
// TL-5 through TL-11 below.
// ################################################################################

// ---------- [TL-5] GUARD — Scheduled Events add/remove ----------
// ---------- hard code-level guard: a dated "Scheduled Events" entry (e.g. "Day 11 — Chūnin
// Exam doors open") can only be removed once the day counter has actually reached it. The
// prompt already says not to clear one just because its due date arrived with nothing shown
// happening, but a background model still does it sometimes (that's what emptied "Scheduled
// Events" back to "(none yet)" while Current Day was still 3) — this makes the earliest-
// possible removal point a hard rule instead of a suggestion.
// Loophole closed: parseDayEntry returning null used to mean "leave this entry alone" on
// BOTH add and remove for every category, including "Scheduled Events" itself. Since every
// guard above (due-day check, narration check, overdue-on-introduction check, silent-rewrite
// check) only ever fires for entries that parse as "Day N — desc", a Scheduled Events entry
// that simply never took that shape — a stray "Chunin Exam Finals" with no day prefix, a
// stray typo, whatever — sailed onto the sheet with zero protection, and could then be
// list_remove'd later with zero protection too (no due-day check possible, no narration
// requirement, nothing). SCHED_CAT_RE identifies a category that's meant to hold dated
// entries (by name, same tolerant match the rest of this function already uses) so those two
// gaps can be closed specifically there, without touching how non-dated categories (e.g.
// Milestones) are allowed to behave.
const SCHED_CAT_RE = /scheduled\s*events?/i;
function guardScheduledEvents(data, panel, worldId, recentLogText){
  if(!data || !data.categories) return data;
  let currentDay = null;
  const readDay = obj => { for(const [k,v] of Object.entries(obj||{})) if(CURRENT_DAY_KEY_RE.test(k)){ const n = parseInt(String(v).replace(/[^\d]/g,''),10); if(!isNaN(n)) currentDay = n; } };
  for(const cat of Object.values(panel.categories||{})) if(cat.type==='kv') readDay(cat.data);
  // Also honor a day change from THIS same turn (already vetted by guardTimelineDay above),
  // so an event due the same day the counter advances to it isn't blocked as "too early".
  for(const cat of Object.values(data.categories)) if(cat && cat.kv) readDay(cat.kv);
  // Removal checks now run unconditionally (not just when currentDay != null) so a
  // schedule-like category with a still-unresolved Current Day (Timeline missing/renamed,
  // a corrupted panel, whatever) fails CLOSED — no narration, no removal — instead of the
  // old behavior of silently skipping every removal check the moment currentDay was null.
  {
    for(const [catName, catUpdate] of Object.entries(data.categories)){
      if(!catUpdate || !Array.isArray(catUpdate.list_remove)) continue;
      const isSchedCat = SCHED_CAT_RE.test(catName);
      const existingCat = panel && panel.categories ? panel.categories[findExistingKey(panel.categories, catName) || catName] : null;
      const panelList = (existingCat && existingCat.type === 'list') ? (existingCat.data || []) : [];
      catUpdate.list_remove = catUpdate.list_remove.filter(entry=>{
        // Scheduled Events entries are permanent now — there's no longer a "due day + narrated
        // in the log" path that clears one. Once added (only ever through the manual "system
        // bro" tile), an entry stays on the sheet forever; the UI is what shows it's passed
        // (dimmed) once Current Day reaches its day, per renderPanelHtml/paintSched.
        if(isSchedCat){
          showGuardWarning(worldId, `Scheduled Events — blocked removing "${entry}": the story can't clear a scheduled event on its own — only the player can, with the ✕ on the entry itself.`);
          return false;
        }
        const parsed = parseDayEntry(entry);
        if(!parsed){
          if(!isSchedCat) return true; // not a dated entry, and not a schedule-shaped category — leave it alone
          // A malformed (non "Day N — desc") entry inside a Scheduled Events-shaped category:
          // no due-day to check, but it still has to be genuinely on the sheet AND actually
          // narrated happening before it can be cleared — same bar as a well-formed one, minus
          // the day-arrival check this format simply can't support.
          const entryLower = String(entry).trim().toLowerCase();
          const stillReal = panelList.some(it => String(it).trim().toLowerCase() === entryLower || normalizeEntryLabel(it) === normalizeEntryLabel(entry));
          if(!stillReal){
            showGuardWarning(worldId, `Scheduled Events — blocked removing "${entry}": no matching entry found on the sheet.`);
            return false;
          }
          if(!eventNarratedInLog(entry, recentLogText)){
            showGuardWarning(worldId, `Scheduled Events — blocked removing "${entry}": the recent log doesn't actually show this happening yet.`);
            return false;
          }
          return true;
        }
        if(currentDay == null){
          showGuardWarning(worldId, `Scheduled Events — blocked removing "${entry}": Current Day isn't tracked on the sheet yet, so a due date can't be verified.`);
          return false;
        }
        // ---- hard requirement: a claimed removal has to correspond to a REAL entry actually
        // on the sheet. Digit-preserving normalization (normalizeEntryLabel — never
        // digit-stripped) tolerates reworded punctuation/spacing, but can never treat two
        // entries with different day numbers as the same entry. Without this, a fuzzy match
        // elsewhere could otherwise be tricked into deleting a genuinely different, still-
        // upcoming entry that only happens to share the same non-numeric description text as a
        // fake, already-past day number the AI proposed removing.
        const entryLower = String(entry).trim().toLowerCase();
        let actual = panelList.find(it => String(it).trim().toLowerCase() === entryLower);
        if(!actual){
          const targetNorm = normalizeEntryLabel(entry);
          const matches = panelList.filter(it => normalizeEntryLabel(it) === targetNorm);
          if(matches.length === 1) actual = matches[0];
        }
        if(!actual){
          showGuardWarning(worldId, `Scheduled Events — blocked removing "${entry}": no matching entry found on the sheet.`);
          return false;
        }
        // Use the REAL matched entry's day number for the due-day check, never the claimed
        // string's own day number — a claimed removal's day can't be trusted on its own (that's
        // exactly the gap that let a fake, already-past day number get used to sneak past this
        // check while a different entry — the one actually matched above — got deleted).
        const actualParsed = parseDayEntry(actual) || parsed;
        const dueDay = actualParsed.day;
        if(currentDay < dueDay){
          showGuardWarning(worldId, `Scheduled Events — blocked removing "${actual}": due on day ${dueDay}, story is only on day ${currentDay}. Events can't be skipped before their day arrives.`);
          return false;
        }
        // The day has arrived, but that's necessary, not sufficient — the log also has to
        // actually show the event happening. Without this, pairing a big time-skip with a
        // claimed "resolved" removal in the same turn (with nothing ever narrated) could clear
        // an event the instant its day was reached, even if the story never depicted it.
        if(!eventNarratedInLog(actual, recentLogText)){
          showGuardWarning(worldId, `Scheduled Events — blocked removing "${actual}": day ${dueDay} has arrived, but the recent log doesn't actually show this happening yet.`);
          return false;
        }
        return true;
      });
      if(catUpdate.list_remove.length === 0) delete catUpdate.list_remove;
    }
  }
  // Scheduled Events can now only ever be ADDED through the manual "system bro" tile
  // (addScheduledEvent, deterministic, always pre-formatted "Day N — desc", never routed
  // through this AI-facing guard at all). So every AI-proposed list_add into a Scheduled
  // Events-shaped category is illegitimate by construction — there's no longer a legitimate
  // case to validate the content of (format, overdue-on-introduction, silent-rewrite), just
  // one case to reject outright. This replaces what used to be three separate passes (format
  // enforcement, overdue-on-introduction check, silent-rewrite/clash check) with a single
  // unconditional block, since none of that content-validation logic can ever be reached by
  // a legitimate add anymore.
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !Array.isArray(catUpdate.list_add)) continue;
    if(!SCHED_CAT_RE.test(catName)) continue;
    for(const entry of catUpdate.list_add){
      showGuardWarning(worldId, `Scheduled Events — blocked adding "${entry}": new scheduled events can only be added through the system bro tile, not narrated into existence.`);
    }
    delete catUpdate.list_add;
  }
  return data;
}

// An AI-driven seed pass for Scheduled Events was tried here and removed — guardScheduledEvents
// would strip anything an AI proposed adding anyway, since a scheduled date's meaning to the
// player is too easy for a model to get subtly wrong when just inferring it from prose. What
// exists instead: the manual "system bro" tile (typed in one at a time), and — for events the
// player already knows about before the story even starts — seedScheduledEventsFromLore below,
// which is deterministic text-pattern matching against explicit "Day N — description" lines
// the player wrote themselves in the world's own setup text, not the AI inventing anything.

// ---------- [TL-7] MANUAL ADD UI — deterministic write (the "system bro" tile) ----------
// Deterministic (no AI call) write of a scheduled event straight into the Timeline/
// Scheduled Events categories, via the same mergePanelUpdate() path everything else
// uses — indistinguishable from an AI-detected event afterward, and picked up by the
// SCHEDULED EVENTS — AUTO-TRIGGER rule in worldSystemPrompt() once Current Day reaches
// it. Wrapped in queueWorldOp so it can never race a background sheet write from the
// story's own AI turn. Only reachable from the "system bro" Scheduled Events tile above
// (structured day + description fields) — never from raw chat text.
async function addScheduledEvent(worldId, parsedDay, desc){
  let day, clamped = false;
  await queueWorldOp(worldId, async ()=>{
    const panel = await getPanel(worldId);
    let currentDay = null;
    for(const cat of Object.values(panel.categories || {})){
      if(cat.type !== 'kv') continue;
      for(const [k, v] of Object.entries(cat.data)){
        if(!CURRENT_DAY_KEY_RE.test(k)) continue;
        const n = parseInt(String(v).replace(/[^\d]/g,''), 10);
        if(!isNaN(n)) currentDay = n;
      }
    }
    if(currentDay == null) currentDay = 1;
    if(parsedDay != null && parsedDay < currentDay) clamped = true;
    day = (parsedDay != null && parsedDay >= currentDay) ? parsedDay : currentDay;
    mergePanelUpdate(panel, { categories: {
      Timeline: { kv: { 'Current Day': String(currentDay) } },
      'Scheduled Events': { list_add: [`Day ${day} — ${desc}`] }
    }});
    await savePanel(worldId, panel);
  });
  return { day, clamped };
}

// ---------- [TL-7b] per-entry delete for Scheduled Events (the ✕ on a chip) ----------
// Manual, player-initiated removal — deliberately separate from guardScheduledEvents above,
// which only ever polices AI-proposed list_remove/list_add and has nothing to do with this
// path. That guard's whole point is to stop the STORY from silently clearing a due date;
// it says nothing about the player themselves choosing to delete an entry from their own
// sheet on purpose. Mirrors deleteSkillEntryById in script_saal.js exactly: matched by the
// entry's own permanent hidden id (never by position or text, so a duplicate-looking "Day
// N — ..." line can't cause the wrong one to go), and only mutates the in-memory panel —
// the caller (the panelContent click handler in script_letter_of_records.js) is responsible
// for savePanel + repaint afterward.
function deleteScheduledEventById(panel, id){
  if(!panel || !panel.categories || !id) return false;
  const schedKey = findExistingKey(panel.categories, 'Scheduled Events');
  const schedCat = schedKey ? panel.categories[schedKey] : null;
  if(!schedCat || schedCat.type !== 'list' || !Array.isArray(schedCat.ids)) return false;
  const idx = schedCat.ids.indexOf(id);
  if(idx === -1) return false;
  // Same ids/data drift guard as deleteSkillEntryById — refuse rather than risk splicing
  // the wrong entry if the two parallel arrays are ever out of sync.
  if(!Array.isArray(schedCat.data) || idx >= schedCat.data.length){
    console.warn(`[scheduled event delete] ids/data out of sync for Scheduled Events (id index ${idx}, data length ${schedCat.data ? schedCat.data.length : 'n/a'}) — refusing to delete to avoid removing the wrong entry`);
    return false;
  }
  schedCat.ids.splice(idx, 1);
  schedCat.data.splice(idx, 1);
  return true;
}

// ---------- [TL-8] LORE SEEDING — "Day N — ..." lines from the world's own setup text ----------
// A second, deterministic (no AI call) way to add Scheduled Events besides the manual
// "system bro" tile: a line the player types in the world-creation "lore" textarea that
// already follows the "Day N — description" shape (the exact same format the tile itself
// writes) gets picked up automatically and added the moment the world is first created —
// no need to also re-type it into the tile afterward. Purely a text-pattern match against
// what the player themselves wrote, same as parseDayEntry already parses for the tile — this
// is NOT the AI inferring or inventing a date from vague setup prose, so it doesn't reopen
// the "the story silently invents a scheduled event" gap that guardScheduledEvents exists to
// close: only an explicit "Day N — ..." (or "Day N: ...", "Day N - ...", spelled-out day
// numbers too) line the player actually wrote is ever picked up.
const LORE_DAY_EVENT_SCAN_RE = /\bday\s+(?:\d+|[a-z]+)\s*[—–:-]\s*\S.*/i;
function parseLoreScheduledEvents(loreText){
  const lines = String(loreText || '').split('\n');
  const found = [];
  const seen = new Set();
  for(const rawLine of lines){
    const line = rawLine.trim();
    if(!line) continue;
    const m = LORE_DAY_EVENT_SCAN_RE.exec(line);
    if(!m) continue;
    const parsed = parseDayEntry(m[0]);
    if(!parsed || !parsed.desc) continue;
    const key = parsed.day + '|' + normalizeEntryLabel(parsed.desc);
    if(seen.has(key)) continue; // same line-shape repeated twice in the text — only seed it once
    seen.add(key);
    found.push(parsed);
  }
  return found;
}
// Only ever called once, right after a brand-new world is first saved (see saveCardBtn.onclick)
// — editing an already-created world's lore later never re-runs this, so re-saving can't
// duplicate entries. Deliberately does its own single getPanel/savePanel round trip rather
// than calling addScheduledEvent per line (which internally queues itself) — running that
// inside this function's own queueWorldOp callback would chain a second queued op onto the
// same per-world queue entry that's still executing, deadlocking on itself.
async function seedScheduledEventsFromLore(world){
  const found = parseLoreScheduledEvents(world.lore);
  if(!found.length) return;
  await queueWorldOp(world.id, async ()=>{
    const panel = await getPanel(world.id);
    let currentDay = 1;
    for(const cat of Object.values(panel.categories || {})){
      if(cat.type !== 'kv') continue;
      for(const [k, v] of Object.entries(cat.data)){
        if(!CURRENT_DAY_KEY_RE.test(k)) continue;
        const n = parseInt(String(v).replace(/[^\d]/g,''), 10);
        if(!isNaN(n)) currentDay = n;
      }
    }
    const seCat = panel.categories['Scheduled Events'];
    const existingNorm = new Set(((seCat && seCat.type==='list') ? seCat.data : []).map(e => normalizeEntryLabel(e)));
    const toAdd = [];
    for(const {day, desc} of found){
      // Same clamp-to-today rule the manual tile uses: a date already in the past when the
      // world is first created snaps to Day 1 (today) rather than being silently dropped.
      const clampedDay = Math.max(day, currentDay);
      const entryText = `Day ${clampedDay} — ${desc}`;
      const norm = normalizeEntryLabel(entryText);
      if(existingNorm.has(norm)) continue;
      existingNorm.add(norm);
      toAdd.push(entryText);
    }
    if(!toAdd.length) return;
    mergePanelUpdate(panel, { categories: { 'Scheduled Events': { list_add: toAdd } } });
    await savePanel(world.id, panel);
  });
}

// ---------- [TL-9] TIMELINE INFO — World / Timeline Name / Starting Condition ----------
// Companion to TL-8 above: three more explicit lines a player can write into a brand-new
// world's own setup/lore textarea, picked up once at world creation the same way —
// deterministic text-pattern matching against what the player themselves wrote, no AI call,
// never re-run against an already-created world's lore on a later re-save. This is what
// feeds the plain, unlabeled Timeline info block that sits above "Day N" on the Letter of
// Records (see the isTimelineCat branch in renderPanelHtml, script_letter_of_records.js):
//
//   Timeline
//   Naruto World
//   Uchiha Massacre Timeline
//   Story begins when you are 5 years old
//   Day 1
//
// Recognized line shapes in the lore text (case-insensitive, colon/dash separator, each on
// its own line, order in the lore text doesn't matter):
//   World: Naruto World
//   Timeline: Uchiha Massacre Timeline
//   Starting: Story begins when you are 5 years old
// Any of the three can be missing from the lore text — a missing one simply never gets a
// line on the sheet; only "Day N" (already permanent via defaultPanel's Timeline kv) is
// guaranteed to always show.
const LORE_TIMELINE_WORLD_RE = /^world\s*[:\-\u2013]\s*(.+)$/im;
const LORE_TIMELINE_NAME_RE = /^timeline\s*[:\-\u2013]\s*(.+)$/im;
const LORE_TIMELINE_STARTING_RE = /^starting\s*[:\-\u2013]\s*(.+)$/im;
// Tolerant key-match regexes for the three new Timeline kv fields — the same role
// CURRENT_DAY_KEY_RE already plays for "Current Day". Used by renderPanelHtml's
// isTimelineCat branch (and could be reused anywhere else that needs to read these back
// out of panel.categories.Timeline.data) so a stray spacing/case difference can't silently
// stop a seeded field from being recognized.
const TIMELINE_WORLD_KEY_RE = /^\s*world\s*$/i;
const TIMELINE_NAME_KEY_RE = /^\s*timeline\s*name\s*$/i;
const TIMELINE_STARTING_KEY_RE = /^\s*starting\s*condition\s*$/i;

function parseTimelineInfoFromLore(loreText){
  const text = String(loreText || '');
  const world = LORE_TIMELINE_WORLD_RE.exec(text);
  const name = LORE_TIMELINE_NAME_RE.exec(text);
  const starting = LORE_TIMELINE_STARTING_RE.exec(text);
  const info = {};
  if(world && world[1].trim()) info['World'] = world[1].trim();
  if(name && name[1].trim()) info['Timeline Name'] = name[1].trim();
  if(starting && starting[1].trim()) info['Starting Condition'] = starting[1].trim();
  return info;
}
// Only ever called once, right after a brand-new world is first saved — same call site as
// seedScheduledEventsFromLore (see saveCardBtn.onclick), and safe to call right alongside it:
// each does its own independent getPanel/savePanel round trip inside its own queueWorldOp,
// so the two never step on each other or need to be merged into one call.
async function seedTimelineInfoFromLore(world){
  const info = parseTimelineInfoFromLore(world.lore);
  if(!Object.keys(info).length) return; // nothing recognized — leave Timeline as just "Day 1"
  await queueWorldOp(world.id, async ()=>{
    const panel = await getPanel(world.id);
    mergePanelUpdate(panel, { categories: { Timeline: { kv: info } } });
    await savePanel(world.id, panel);
  });
}

// Shared category-name match for the Timeline category itself — same tolerant-match role
// SCHED_CAT_RE plays for Scheduled Events. Used by both post-guards directly below, and
// safe to reuse anywhere else that needs to identify Timeline by name rather than the
// four category-name literal "Timeline" (renderPanelHtml's isTimelineCat currently uses its
// own inline copy of this same pattern — fine, since a plain /^timeline$/i literal can't
// drift out of sync with this const, but this is the canonical one going forward).
const TIMELINE_CAT_RE = /^timeline$/i;

// ---------- [TL-10] Group 5 — POST GUARD: block the story from arbitrarily rewriting
// World / Timeline Name / Starting Condition ----------
// Same shape as guardScheduledEvents (data/panel/worldId) and called from the same place in
// the guard pipeline (wherever that runs guardScheduledEvents today — see that function's
// own call site). Closes the gap flagged earlier: once seedTimelineInfoFromLore (TL-9) has
// set a non-empty value for one of these three fields, nothing previously stopped a later
// background panel update from silently rewriting it the same way Identity/Status fields
// can normally be updated turn to turn — Timeline's lore-seeded fields are meant to be fixed
// at world creation, not something the story narrates changes to. A field that's still EMPTY
// (never seeded, or seeded with only one or two of the three lines) is left open so it can
// still be filled in later — this only blocks OVERWRITING an already-set value, never a
// first-time set.
function guardTimelineInfo(data, panel, worldId){
  if(!data || !data.categories) return data;
  const timelineKey = findExistingKey(panel.categories || {}, 'Timeline');
  const existingCat = timelineKey ? panel.categories[timelineKey] : null;
  const existingData = (existingCat && existingCat.type === 'kv') ? existingCat.data : {};
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !catUpdate.kv || !TIMELINE_CAT_RE.test(catName)) continue;
    for(const [k, v] of Object.entries(catUpdate.kv)){
      const isInfoField = TIMELINE_WORLD_KEY_RE.test(k) || TIMELINE_NAME_KEY_RE.test(k) || TIMELINE_STARTING_KEY_RE.test(k);
      if(!isInfoField) continue; // Current Day and anything else on Timeline: not this guard's concern
      const existingKeyMatch = findExistingKey(existingData, k);
      const existingVal = existingKeyMatch ? String(existingData[existingKeyMatch]).trim() : '';
      if(existingVal && existingVal !== String(v).trim()){
        showGuardWarning(worldId, `Timeline — blocked changing "${k}" from "${existingVal}" to "${v}": this was set when the world was created and the story can't rewrite it.`);
        delete catUpdate.kv[k];
      }
    }
    if(catUpdate.kv && Object.keys(catUpdate.kv).length === 0) delete catUpdate.kv;
  }
  return data;
}

// ---------- [TL-11] Group 6 — POST GUARD: block Current Day from moving backward or
// skipping past a Scheduled Event ----------
// Same concept as prechecker Groups 8 and 10 (Section 1 above), but as a manual, deterministic
// safety net on the AI's own proposed panel update itself — not just on the player's message
// before it sends. The prechecker only ever sees what the PLAYER typed; it can't stop the
// story's own reply from proposing an out-of-bounds Current Day on its own (e.g. narrating a
// skip the player never asked for, or getting the arithmetic wrong on one they did). Same
// shape as guardScheduledEvents/guardTimelineInfo (data/panel/worldId) — called from the same
// guard pipeline, right alongside them.
function guardTimelineDay(data, panel, worldId){
  if(!data || !data.categories) return data;
  let currentDay = null;
  for(const cat of Object.values(panel.categories || {})){
    if(cat.type !== 'kv') continue;
    for(const [k, v] of Object.entries(cat.data)){
      if(!CURRENT_DAY_KEY_RE.test(k)) continue;
      const n = parseInt(String(v).replace(/[^\d]/g,''), 10);
      if(!isNaN(n)) currentDay = n;
    }
  }
  if(currentDay == null) currentDay = 1;
  const schedKey = findExistingKey(panel.categories || {}, 'Scheduled Events');
  const schedCat = schedKey ? panel.categories[schedKey] : null;
  const schedList = (schedCat && schedCat.type === 'list') ? (schedCat.data || []) : [];
  // Nearest not-yet-reached event — same "earliest Day N still ahead of (or equal to) today"
  // definition timelinePrecheckDetectEventViolation (Group 10) already uses.
  const upcoming = schedList
    .map(e => parseDayEntry(e))
    .filter(p => p && p.day >= currentDay)
    .sort((a, b) => a.day - b.day)[0];
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !catUpdate.kv || !TIMELINE_CAT_RE.test(catName)) continue;
    for(const [k, v] of Object.entries(catUpdate.kv)){
      if(!CURRENT_DAY_KEY_RE.test(k)) continue;
      const proposed = parseInt(String(v).replace(/[^\d]/g,''), 10);
      if(isNaN(proposed)){
        showGuardWarning(worldId, `Timeline — blocked setting Current Day to "${v}": not a valid day number.`);
        delete catUpdate.kv[k];
        continue;
      }
      if(proposed < currentDay){
        showGuardWarning(worldId, `Timeline — blocked moving Current Day back to ${proposed}: the story is already on day ${currentDay}. The day can't move backward.`);
        delete catUpdate.kv[k];
        continue;
      }
      if(upcoming && proposed > upcoming.day){
        showGuardWarning(worldId, `Timeline — blocked setting Current Day to ${proposed}: that skips past "${upcoming.desc}" on day ${upcoming.day}. Current Day can only advance up to day ${upcoming.day} until that event is resolved.`);
        delete catUpdate.kv[k];
      }
    }
    if(catUpdate.kv && Object.keys(catUpdate.kv).length === 0) delete catUpdate.kv;
  }
  return data;
}

