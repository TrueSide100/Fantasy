/* script_saal.js — Skills & Abilities and Learning: the deterministic guards
   that keep those two sections of the Letter of Records honest.

   This is one quarter of what used to be a single script_letter_of_records.js,
   later split out into this file (Skills & Abilities + Learning) and three
   siblings: script_finance.js (Finances), script_inventory_equip.js
   (Inventory/Equip Box), and script_tase.js (Timeline/Scheduled Events) —
   split so each pair of sections can be read and edited independently of the
   others.
   Depends on globals from index.html's inline Section 1 (load that file first); load
   order relative to script_chatroom.js, script_finance.js, script_inventory_equip.js,
   and script_tase.js doesn't matter — all share one global scope.

   The data model/schema, merge engine, panel rendering, most of the pre-send claim
   checks, and the Relationships short-label helper all live in
   script_letter_of_records.js, which calls many functions defined here
   (guardSkillProgress, guardSkillGraduation, seedSkillsFromLore, etc.) from its own
   schema/migration/merge-pipeline code. The one piece of the pre-send claim checks
   that lives here instead is the ability/skill claim checker (Section 6 below) —
   it's ability-specific, so it moved here rather than staying with the
   currency/inventory checkers in script_letter_of_records.js.

   One cross-file dependency worth flagging: normalizeSkillLabel and guardSkillGraduation
   (both in the Skills & Abilities section below) are called from
   script_inventory_equip.js's Inventory section, so an ability referenced from an
   Inventory item is checked against the same normalized name and graduation state
   Skills & Abilities itself uses. Safe across the file split since all files share one
   global scope and are loaded together.

   Organized into 5 numbered sections below (renumbered from an earlier 4-section version;
   Learning, the claim check, and the info modal entries each shifted down by one to make
   room for the new Section 4):

     3. SKILLS & ABILITIES — GUARDS, MIGRATION, LORE & FORMAT — the deterministic rules,
                              one-time repairs, and world-creation seeding that keep the
                              permanent record honest. 8 groups:
          Group 1  Item-vs-power routing backstop
               (SKILL_ITEM_NOUN_SET, skillEntryLooksLikeItem, guardItemVsPowerRouting)
          Group 2  Lore-seeding for starting abilities
               (seedSkillsFromLore)
          Group 3  Mastery graduation out of Learning
               (promoteMasteredSkills)
          Group 4  Id numbering scheme, MERGED with its roman-numeral display — the roman
               numeral is computed once and baked into the id itself at mint time, rather
               than being recomputed on every render
               (genSkillId, numFromSkillId, SKILL_ROMAN_TABLE, toSkillRoman, romanFromSkillId)
          Group 5  Graduation backstop guard (anti-cheat)
               (normalizeSkillLabel, normalizeSkillIdentity, guardSkillGraduation)
          Group 6  Save-file cleanup / migration (in the order: legacy structural migration,
               then legacy id migration, then duplicate-cleanup repair)
               (migrateSkillCategoryNames, migrateLegacySkillIds, repairDuplicateSkills)
          Group 7  Import — documents that Group 6 above (plus Section 5's own duplicate-key
               repair) is what brings an imported story/file's Skills & Abilities / Learning
               data in line with THIS code's rules, not whatever the source used
          Group 8  Innate Power / Affinity — world-creation only, never chat-created
               (RESERVED_SKILL_TAG_RE, guardInnateAffinityChatRestriction)

     4. SKILLS & ABILITIES — CORE LIST & OPERATIONS — the actual per-world list and the two
                              player-facing actions performed directly on it. 3 groups:
          Group 1  The Skills & Abilities / Learning list itself — documents the underlying
               per-world, continuously-updating data structure everything above reads/writes
          Group 2  Per-entry delete
               (deleteSkillEntryById)
          Group 3  Fusion — combining two owned entries into a new one, named by the player via
               an in-chat picker rather than an AI-guessed name
               (FUSE_TRIGGER_RE, isFusedSkillKey, skillFullNameInText, namedOwnedSkillsInText,
               skillBaseName, buildFusionNameOptions, guardSkillFusion — sets
               panel.pendingFusion, consumed by attachFusionPromptIfPending/resolveFusionChoice
               in script_chatroom.js)

     5. LEARNING            — in-progress percentage tracking. Skills graduate OUT of
                              here into Section 3/4 above once they pass 90%.
          5.1  Duplicate-key cleanup repair
               (repairDuplicateLearningKeys)
          5.2  Percentage-progress guard — also where a "(Fusion)" entry's halved
               step (+5 instead of +10) and creation-on-fuse exception live
               (SKILL_PCT_RE, PRACTICE_TRIGGER_RE, skillLabelWords,
               skillMentionedInText, guardSkillProgress)

     6. PRE-SEND CLAIM CHECK — ABILITY / SKILL — moved from script_letter_of_records.js.
                              Called from checkClaimAgainstRecords in that file.
                              Fully manual, regex-only, no AI. Groups 1-14:
                              1 read whole input (player only, never narrator), 2 verb list,
                              3 fusion-verb list (merge, unite, combine, fuse, blend — all
                              forms — feeds the same verbRe as Group 2, so a fusion verb runs
                              through the exact same downstream lookup as any other claim
                              verb), 4 verb match or pass: checks the verb against both lists
                              (Group 2's core verbs and Group 3's fusion verbs) — a verb from
                              either present, proceed; no verb from either, skip every group
                              below and pass, 5 once a Group 2/3 verb matches, check whether a
                              skill/ability/Learning-shaped NAME is attached to it at all (not
                              yet whether it's real) — name attached, proceed; no name
                              attached, pass and skip every group below, 6 sheet's own list —
                              Skills & Abilities AND Learning, current world only, 7 find the
                              name in that list / pass or don't, 8 category prefix optional,
                              9 real name can't change / pass or block, 10 block if the match
                              is still in Learning (not mastered yet), 11 helping verbs +
                              negatives always pass, 12 desire/aspiration verbs (desire, want,
                              hope, crave, seek, dream, wish — each in its five conjugated
                              forms, affirmative or negated) are never a live claim either —
                              pass, 13 preference/selection verbs (prefer, favor, choose,
                              select, like better, rather have/has/had/use/choose/pick/etc,
                              pick, go for, prioritize, value, appreciate — each conjugated,
                              affirmative or negated) are never a live claim either — pass,
                              14 stopping/discontinuation verbs (stop, quit, cease, abandon,
                              give up (on), drop, discontinue, halt — each conjugated,
                              affirmative or negated) are never a live claim either — pass.
                              (prechecker, CLAIM_VERB_SRC, CLAIM_FUSION_VERB_SRC,
                              CLAIM_SKIP_BEFORE_SRC, CLAIM_DESIRE_VERB_SRC,
                              CLAIM_PREFERENCE_VERB_SRC, CLAIM_STOP_VERB_SRC, CLAIM_STRIP_WORDS,
                              claimPhraseWords, sameWordRoot, panelEntryWordSets,
                              sequenceMatches, phraseMatchesEntry, abilityWordsMatch)

     7. INFO MODAL ENTRIES  — CAT_INFO_SAAL (moved from script_letter_of_records.js'
                              CAT_INFO): the "what is this section?" text for Skills
                              & Abilities and Learning. getCatInfo in
                              script_letter_of_records.js checks this array right
                              after its own CAT_INFO.

   Timeline and Scheduled Events — the day-advancement and dated-entry sections that
   used to sit alongside these two — now live in script_tase.js.

   Order is for readability only — every top-level binding is a function
   declaration or a plain const assigned at load time, so nothing above is
   order-sensitive at runtime.
   ################################################################################ */


// ################################################################################
// SECTION 3 — SKILLS & ABILITIES — GUARDS, MIGRATION, LORE & FORMAT
// The deterministic rules, one-time save repairs, and world-creation seeding that keep
// the permanent record honest. 8 groups (see file header above for the full index).
// The actual per-world list this operates on, plus per-entry delete and fusion, now live
// in Section 4 right below — split out because those are direct player-facing operations
// on the list itself, rather than background guards/migrations that run on every turn.
// ################################################################################

// ============ GROUP 1 — Item-vs-power routing backstop (was 3.9) ============
// ---------- 3.9 — item-vs-power backstop: keeps physical objects out of Skills & Abilities ----------
// Hard code-level guard: "Skills & Abilities" is only for something the character's
// own body or mind can do — a power, jutsu, spell, technique, invocable mark/rune/sigil, or a
// superhuman trait (strength, regeneration, elemental control, a "system"-granted ability, and
// so on). A physical object — a magic sword, an enchanted ring, a scroll, a potion, a wand, a
// "system"-granted device — belongs in Inventory instead, no matter how supernatural its
// effect: the power lives in the object, not in the character. The system prompt already tells
// the model this (see ITEM VS POWER in PANEL_SYS_PROMPT), but the background model still slips
// an item-shaped entry into Skills & Abilities from time to time, especially right after the
// player acquires something magical. This is the backstop: strips any proposed Skills &
// Abilities list_add that reads like a physical object rather than a power. It never touches
// Inventory itself — an item that's genuinely magical still belongs there and this guard leaves
// it alone; it only ever blocks the WRONG category, never the item's existence.
//
// Deliberately conservative and narrow, same philosophy as the claim-checker below: only flags
// an entry on a strong signal, never a guess. Two independent signals, either one is enough:
//   1. A leading quantity ("1 Ring of Flame", "3 Scrolls of Binding") — a genuine power is never
//      counted this way; only a stackable Inventory-style entry carries a leading number.
//   2. The entry's own LAST significant word is a concrete, wearable/carryable object noun
//      (ring, sword, wand, scroll, potion, ...) — real item names are built noun-last in English
//      ("Ring of Flame", "Flame Amulet", "Healing Potion"), so this catches the common naming
//      pattern without needing to actually understand the entry's meaning. A genuine power/skill
//      name that happens to end in a different word is never touched by this at all.
const SKILL_ITEM_NOUN_SET = new Set([
  'sword','blade','dagger','knife','axe','hammer','spear','lance','bow','crossbow','gun','pistol',
  'rifle','staff','wand','rod','scepter','sceptre','shield','armor','armour','helmet','helm',
  'gauntlet','gauntlets','glove','gloves','boot','boots','cloak','cape','robe','ring','amulet',
  'pendant','necklace','talisman','charm','bracelet','earring','earrings','crown','tiara','mask',
  'orb','gem','gemstone','crystal','stone','tablet','scroll','tome','grimoire','codex','manual',
  'book','vial','potion','elixir','tonic','brew','draught','flask','bottle',
  'device','gadget','contraption','machine','relic','artifact','trinket','seal','sigil','totem',
  'card','key','coin','token',
  // Anime/ninja-genre weapon and gear nouns — same reasoning as the Western fantasy set above:
  // these are physical objects a technique might be used WITH or ON, never a power themselves,
  // so a proposed Skills & Abilities entry ending in one of these belongs in Inventory instead.
  'kunai','shuriken','shurikens','katana','wakizashi','tanto','naginata','nunchaku','nunchuck',
  'nunchucks','sai','sais','kama','tonfa','tonfas','tessen','senbon','needle','needles',
  'vambrace','vambraces','protector'
]);
function skillEntryLooksLikeItem(entry){
  const s = String(entry||'').trim();
  if(!s) return false;
  if(/^[\d,]+\s+\S/.test(s)) return true; // leading quantity, same shape splitItemEntry parses for Inventory
  const words = s.toLowerCase().replace(/[^a-z0-9\s]/g,' ').trim().split(/\s+/).filter(Boolean);
  if(!words.length) return false;
  // Signal 3 (bug fix): the extremely common "[Item] of [Descriptor]" naming pattern — "Ring of
  // Flame", "Sword of Shadows", "Crown of Thorns", "Amulet of Vigor" — puts the actual item noun
  // FIRST, not last, so the trailing-word check below (signal 2) never catches it: "Ring of
  // Flame" ends in "flame", and "flame" isn't a physical-object noun. Checked narrowly (item
  // noun immediately followed by the literal word "of") so a genuine power name that merely
  // starts with an object-shaped word is never falsely caught.
  const first = words[0];
  const firstSingular = first.replace(/s$/,'');
  if(words.length >= 3 && words[1] === 'of' && (SKILL_ITEM_NOUN_SET.has(first) || SKILL_ITEM_NOUN_SET.has(firstSingular))){
    return true;
  }
  const last = words[words.length-1];
  const lastSingular = last.replace(/s$/,''); // loose singular fold for a trailing plural (Scrolls -> Scroll)
  return SKILL_ITEM_NOUN_SET.has(last) || SKILL_ITEM_NOUN_SET.has(lastSingular);
}
function guardItemVsPowerRouting(data){
  if(!data || !data.categories) return data;
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!/^skills?(\s|&|$)/i.test(catName.trim())) continue;
    if(!catUpdate || !Array.isArray(catUpdate.list_add)) continue;
    catUpdate.list_add = catUpdate.list_add.filter(it=>{
      if(skillEntryLooksLikeItem(it)){
        console.warn(`[item-vs-power guard] blocked "${it}" from entering Skills & Abilities — reads like a physical object, not a power; items belong in Inventory instead`);
        return false;
      }
      return true;
    });
    if(catUpdate.list_add.length === 0) delete catUpdate.list_add;
  }
  return data;
}




// ============ GROUP 2 — Lore-seeding for starting abilities (was 3.10) ============
// ---------- 3.10 — lore seeding: starting abilities filled in before play begins ----------
// For the same underlying reason seedTimelineFromLore existed (see that module below):
// anything stated in the world's own setup text (an inborn bloodline power, a technique the
// character already knows, a trained proficiency they start the story with, or an AI/game-like
// "system" — status window, cultivation system, power system, daily check-in system, etc. —
// already bound to the character) needs to land on the sheet BEFORE play begins — the regular
// per-turn updatePanel() only ever reads the actual chat log, never world.lore directly, so a
// stated starting ability that the opening scene doesn't happen to restate verbatim would
// otherwise never make it onto the sheet at all. A "system" mechanic is treated the same as any
// other starting ability here (see PANEL_SYS_PROMPT's SKILL & ABILITY PROGRESS section in
// script_chatroom.js, which already treats a system-granted power the same way during live
// play — this pass just extends that same recognition to world-creation text).
// Everything this pass finds is, by definition, something the character can already fully do
// at story start — never a still-in-progress skill — so it goes straight into "Skills &
// Abilities" and "Learning" is explicitly off-limits here; only actual training shown during
// play should ever create a Learning entry.
// Shared by both the whole-lore gate and the per-entry proximity check inside seedSkillsFromLore
// below — kept as one definition so the two checks can never drift out of sync with each other.
// Bug fix: several alternatives below used to have no trailing word-boundary, so they matched as
// a bare PREFIX of completely unrelated real words — "skill" inside "skillet", "mana" inside
// "manager"/"manatee"/"manacle", "organ" inside "organic"/"organize"/"organization" — meaning
// ordinary sentences ("she picked up a skillet", "the shop manager") wrongly satisfied both the
// whole-lore gate and the per-entry grounding check, defeating the point of either. Fixed with
// either a trailing \b or a negative lookahead blocking the specific unrelated words. Also fixed
// the opposite bug: "art\b"/"form\b"/"style\b" required the word to end exactly there, so they
// never matched their own plurals ("arts", "forms", "styles") even though those are completely
// normal phrasing ("various magical arts", "unique fighting styles"). "train" is a deliberate,
// narrower tradeoff: matched only with an -ed/-ing/-er/-ee/-s suffix, never bare, since the bare
// word is exactly as likely to mean the vehicle as the verb, and a vehicle mention on its own
// should never be able to satisfy this gate; the residual gap is a bare present-tense "I train
// hard" alone won't match this word (something else in the same sentence almost always will).
const ABILITY_CONTEXT_RE = /\b(power|abilit|skills?(?!et)|techniqu|jutsu|spell|magic|affinit|innate|inborn|bloodline|born with|gift|talent|master|train(?:ed|ing|er|ee|s)\b|learn|studied|cultivat|system|status\s*window|interface|organs?(?!ic|iz)|mutat|mutant|curse|blessing|supernatural|superhuman|enchant|sorcery|wizard|elemental|psychic|telekin|energy|chakra|mana(?!ge|cle|tee)|\bki\b|aura|arts?\b|forms?\b|styles?\b)/i;
async function seedSkillsFromLore(world){
  if(!world.lore || !world.lore.trim()) return;
  // Hard code-level gate, checked BEFORE even calling the model: the gibberish filter further
  // below (looksLikeGibberishSkillLabel) only catches labels that don't look like real words at
  // all — it does nothing against a real dictionary word or name that has no actual connection
  // to a power/skill (e.g. "venda" slipping through because it happens to be a real word, even
  // though nothing in the setup text describes it as an ability). The actual signal that
  // matters is whether the lore text contains ANY language that indicates a power/skill/system
  // is being described in the first place. If none of these context words appear anywhere in
  // the lore at all, there is nothing legitimate for this pass to find — skip the model call
  // entirely and add nothing, rather than trusting the model's own judgment on borderline text.
  if(!ABILITY_CONTEXT_RE.test(world.lore)){
    console.warn('[skill guard] skipped Skills & Abilities lore-seed entirely — no power/skill/system language found anywhere in the world\'s setup text');
    return;
  }
  const panel = await getPanel(world.id);
  const prompt = `World setup text (this world has no story log yet — nothing has happened in it):\n${world.lore}\n\nCurrent character sheet:\n${panelToText(panel)}\n\nThis pass is ONLY for "Skills & Abilities" — ignore everything else the setup text mentions (items, currency, timeline, etc.), those get picked up in their own pass or once the story actually begins. List every skill, technique, spell, bloodline trait, innate power, elemental/magical affinity, or "system"/status-window mechanic this setup text states the character ALREADY has at the start of the story — fully-formed, ready to use right now, whether it's innate (a bloodline, a granted power, a natural affinity), an AI-like system bound to the character (a status window, an interface, a cultivation system, a power system, a daily check-in system, a tenfold-amplification-style system, or any other novel/game-style system already active on the character), or something they're stated to have already learned/trained/mastered before the story begins. A stated system counts here even if the text only says the character HAS or IS BOUND TO it and doesn't spell out what it does yet — add it as its own entry (e.g. "Cultivation System") rather than skipping it for being vague. Add each as a plain entry in "Skills & Abilities" (a list category), EXCEPT: an entry that's innate/inborn and not something trained or granted-as-a-technique (a bloodline power, a natural gift the character was simply born with) must be suffixed " (Innate Power)", and an entry describing an elemental/magical/spiritual affinity or natural aptitude (e.g. "Fire Affinity", "Water Affinity") must be suffixed " (Affinity)" — exact wording, parentheses included, nothing else gets either suffix. This is the ONLY point in the whole app where an "(Innate Power)" or "(Affinity)" entry may ever be created — the live story AI is never allowed to add one later during play, no matter what the story narrates, so get every one of them here. Do NOT create a "Learning" entry for anything here, even if the text describes the character as still improving or not yet a master at it — "Learning" is only ever for training the player actually does DURING play; only skip an ability entirely if the text explicitly says the character hasn't started learning it yet (a stated future goal, not a current ability). Strict scope — an entry must be a genuine innate trait, inborn/bloodline power, superpower, superhuman ability, skill, technique, jutsu, spell, art, form, style, elemental/spiritual/magical affinity, special/mutated organ, mental or psychic power, unique physiology or constitution, martial-arts style, granted blessing or curse, or an AI/game-like "system" mechanic in the novel/anime sense described above. It must NOT be: a mundane real-world skill or hobby with no fictional/superhuman element (cooking, driving, a language, small talk, playing an instrument), a personality trait or ordinary physical trait (brave, tall, fast reflexes on their own with no named technique), a job/role/title (blacksmith, knight, student), a piece of backstory or relationship, a possession or piece of equipment (that belongs in Inventory, never here), or any other stray word or phrase from the setup text that isn't actually naming a power/technique/system. If nothing in the text meets this bar, it is completely correct to add nothing at all — do not stretch ordinary text into an entry just to have something to list. The test that matters most: could the character actually DO something with this during play — invoke it, activate it, fight with it, be empowered by it? If an entry is just flavor/descriptive text with nothing the character can actually use or act on, it does not belong here. A few examples of the line: "the character was born with the Ember Bloodline, letting them summon and control small flames" → ADD "Ember Bloodline (Innate Power)"; "she has trained for years and is a master swordfighter" → ADD "Swordsmanship"; "he is bound to the Hunter System, an interface that tracks his stats" → ADD "Hunter System"; "her left eye is a mutated Sharingan-like organ that lets her copy techniques she sees" → ADD "Mutated Copy Eye"; "he was born clumsy but kind-hearted" → DO NOT ADD (personality/physical trait, no actual power); "she works as a baker in the village" → DO NOT ADD (a job, not a power); "he owns a sword passed down from his father" → DO NOT ADD (belongs in Inventory, not a power the character's own body/mind has); "the kingdom has stood for 200 years" → DO NOT ADD (worldbuilding, not a character ability); a lone unexplained word or name with nothing describing what it does or where it came from → DO NOT ADD (nothing to actually list as a usable ability).`;
  try{
    const bgModel = await getGeminiBgModel();
    const raw = await askAIWithRetry(PANEL_SYS_PROMPT, prompt, bgModel);
    const data = extractJsonObject(raw);
    if(!data || !data.categories) return;
    // Belt-and-suspenders: keep only Skills & Abilities list_add output from this pass — no
    // Learning entries, no other category, since there's no story log here to ground anything
    // else the model might try to add, and Learning is explicitly off-limits for this pass.
    const skillsOnly = { categories: {} };
    for(const [name, upd] of Object.entries(data.categories)){
      if(!/^skills?(\s|&|$)/i.test(name.trim())) continue;
      if(!upd || !Array.isArray(upd.list_add) || !upd.list_add.length) continue;
      const cleaned = upd.list_add.filter(label => {
        if(looksLikeGibberishSkillLabel(label)){
          console.warn(`[skill guard] blocked lore-seeded entry "${label}" — doesn't look like a real word/name`);
          return false;
        }
        if(!entryGroundedInLore(label, world.lore, ABILITY_CONTEXT_RE)){
          console.warn(`[skill guard] blocked lore-seeded entry "${label}" — sits in the lore text with no power/skill/system language anywhere near it`);
          return false;
        }
        return true;
      });
      if(cleaned.length) skillsOnly.categories[name] = { list_add: cleaned };
    }
    if(Object.keys(skillsOnly.categories).length){
      mergePanelUpdate(panel, skillsOnly);
      await savePanel(world.id, panel);
    }
  }catch(e){ showBackgroundWarning(world.id, 'Skills & Abilities seed', e); }
}


// Hard code-level backstop for seedSkillsFromLore below: even with the prompt above telling the
// model what to skip, an LLM can still slip and hand back a meaningless label built from real
// setup text (a placeholder, a scrambled/random string, a lone fragment with no real word in
// it) — this catches that deterministically rather than trusting the model's own judgment.
// Strips the (Innate Power)/(Affinity) tag first (that's a legitimate suffix, not part of the
// label being judged), then checks whether the label is actually made of real-looking words:
// a word needs a vowel (a/e/i/o/u, including y as a vowel stand-in) and at least 2 letters to
// count as "real" on its own — bare consonant clusters ("bbn", "kkmx") or single letters ("T")
// don't. An entry is rejected if it has no real words at all, or if real words make up less
// than half of it — a short label needs every word pulling weight; a long one can tolerate an
// invented proper noun or two (fantasy jutsu/spell names often coin a word) without being
// thrown out just for that.
function looksLikeGibberishSkillLabel(label){
  const base = skillBaseName(label).toLowerCase();
  const words = base.match(/[a-z]+/g) || [];
  if(!words.length) return true; // nothing alphabetic at all — reject
  const isRealish = w => w.length >= 2 && /[aeiouy]/.test(w);
  const realCount = words.filter(isRealish).length;
  return realCount === 0 || realCount < words.length / 2;
}
// Second layer, catching what looksLikeGibberishSkillLabel structurally cannot: a real word or
// name (like "venda") that simply has nothing to do with any power — it reads fine letter-wise
// but isn't actually describing an ability anywhere in the text. Rather than judge the word in
// isolation, check whether it sits near actual power/skill/system language IN THE LORE ITSELF:
// find where the entry's own name appears in the raw lore text and look at a generous window of
// surrounding text for the same context vocabulary the top-level ABILITY_CONTEXT_RE gate checks
// for. A wide window (300 chars each side) tolerates a full descriptive sentence around the
// name without being so wide it stops meaning anything. If the entry's name can't be found in
// the lore text at all (the model paraphrased/combined wording rather than quoting it), this is
// deliberately permissive and lets it through — punishing a reasonable paraphrase would cause
// more harm than the rare invented-name-with-no-textual-anchor case it might miss.
function entryGroundedInLore(label, loreText, contextRe){
  const base = skillBaseName(label).toLowerCase().trim();
  if(!base) return false;
  const lore = String(loreText||'').toLowerCase();
  const idx = lore.indexOf(base);
  if(idx === -1) return true; // can't locate it verbatim — don't penalize a paraphrased name
  const start = Math.max(0, idx - 300);
  const end = Math.min(lore.length, idx + base.length + 300);
  return contextRe.test(lore.slice(start, end));
}




// ============ GROUP 3 — Mastery graduation out of Learning (was 3.6) ============
// ---------- 3.6 — mastery graduation out of Learning ----------
// A "Learning" entry that PASSES 90% graduates automatically: it's removed from Learning
// and added to Skills & Abilities as a normal, permanently-usable entry. "Passes" means
// strictly greater than 90 — landing exactly on 90% (e.g. after 9 practice reps at a flat
// +10% each) is not enough yet; the very next confirmed rep (→100%) or anything else that
// pushes it above 90 is what triggers graduation.
function promoteMasteredSkills(panel){
  if(!panel || !panel.categories) return false;
  const learningKey = findExistingKey(panel.categories, 'Learning');
  if(!learningKey) return false;
  const learningCat = panel.categories[learningKey];
  if(!learningCat || learningCat.type !== 'kv') return false;
  if(!learningCat.ids) learningCat.ids = {};
  // Numeric >90 rather than an exact "100%" string match — ANY value that ends up above 90,
  // however it got there (a normal +10% step landing on 100, a resync correction, a migration,
  // or a bug that overshoots past 100), must graduate. This is the only path that moves an
  // entry out of Learning, so a strict ">=100 only" check here was a single point of failure:
  // a value that overshot 100 from some other code path, or one that was intentionally allowed
  // to graduate as soon as it clears 90, would otherwise get stuck in Learning forever.
  const masteredKeys = Object.keys(learningCat.data).filter(k => {
    const n = parseFloat(String(learningCat.data[k]).replace('%','').trim());
    return !isNaN(n) && n > 90;
  });
  if(masteredKeys.length === 0) return false;
  const skillsKey = findExistingKey(panel.categories, 'Skills & Abilities') || 'Skills & Abilities';
  if(!panel.categories[skillsKey]) panel.categories[skillsKey] = { type:'list', data:[], ids:[] };
  const skillsCat = panel.categories[skillsKey];
  if(!Array.isArray(skillsCat.ids)) skillsCat.ids = [];
  masteredKeys.forEach(k=>{
    const carriedId = learningCat.ids[k];
    delete learningCat.data[k];
    delete learningCat.ids[k];
    // Identity-preserving comparison (see normalizeSkillIdentity above) — a fused/tagged
    // variant of an owned skill (e.g. "Fireball (Fusion)" graduating while plain "Fireball" is
    // already owned) must NOT be treated as the same entry and silently dropped here.
    const already = skillsCat.data.some(it => normalizeSkillIdentity(it) === normalizeSkillIdentity(k));
    if(!already){
      skillsCat.data.push(k);
      // the graduated skill keeps the SAME hidden ID it had while it was a Learning entry —
      // graduating from a percentage bar to a plain owned ability is a state change, not a
      // new entry, so nothing downstream should treat it as having reset. A missing
      // carriedId (only possible for a pre-numbered-scheme legacy save that skipped the
      // migration) falls back to a fresh genSkillId rather than the old bare genId(), so
      // it still comes out with a proper "#N" number.
      skillsCat.ids.push(carriedId || genSkillId(panel));
    }
  });
  return true;
}




// ============ GROUP 4 — Id numbering scheme + roman-numeral display (was 3.1 + 3.2) ============
// MERGED (per request): numbering and the roman-numeral display used to be two separate
// steps — genSkillId minted the hidden id at creation time, and toSkillRoman(numFromSkillId(id))
// re-derived the roman numeral from scratch every single time something was rendered. That
// meant an entry effectively had two things "assigned" to it (a hidden id, and a roman numeral
// re-computed on demand) instead of one. Now there is only ONE assignment: the moment
// genSkillId mints an entry's hidden id, it also computes that entry's roman numeral right then
// and bakes it into the id string itself. Nothing downstream ever recomputes a roman numeral
// from a number again — it just reads the numeral straight out of the id it already has.
//
// Id shape: "s<N>_<roman>_<random>", e.g. "s7_vii_x7k2p9q"
//   - "s"      — category prefix (Skills & Abilities / Learning), same role as before.
//   - "<N>"    — the arabic sequence number, kept for internal ordering/lookups
//                (numFromSkillId still reads this part, unchanged).
//   - "<roman>"— the SAME number, pre-rendered as lowercase roman numerals ("vii") and
//                embedded right in the id — this is the piece that used to be recomputed
//                separately every render via toSkillRoman(numFromSkillId(id)). Outward-facing
//                display just wraps this in parentheses ("(vii)"); nothing recomputes it.
//   - "<random>" — the original hidden uniqueness suffix, still present, still hidden — the
//                roman numeral rides alongside it inside the same id, it doesn't replace it.
// So: outside, what's shown is the roman numeral (wrapped in parens for display); inside that
// same id, still tucked away, is the hidden random suffix — one id, minted once, carries both.
function genSkillId(panel){
  if(typeof panel.skillNumSeq !== 'number' || isNaN(panel.skillNumSeq)) panel.skillNumSeq = 0;
  panel.skillNumSeq += 1;
  const num = panel.skillNumSeq;
  const roman = toSkillRoman(num); // computed exactly once, right here, at mint time
  return 's' + num + '_' + roman + '_' + Math.random().toString(36).slice(2, 9);
}
function numFromSkillId(id){
  const m = /^s(\d+)_/.exec(String(id||''));
  return m ? parseInt(m[1], 10) : null;
}
// ---------- roman-numeral computation ----------
// Kept as its own function because something still has to compute a roman numeral the FIRST
// time — genSkillId calls this exactly once, at creation, to bake the result into the id (see
// above). It's also the fallback path below for ids minted before this merge existed.
const SKILL_ROMAN_TABLE = [
  [1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],
  [100,'c'],[90,'xc'],[50,'l'],[40,'xl'],
  [10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']
];
function toSkillRoman(num){
  let n = parseInt(num, 10);
  if(!n || n < 1) return '';
  let out = '';
  for(const [value, sym] of SKILL_ROMAN_TABLE){
    while(n >= value){ out += sym; n -= value; }
  }
  return out;
}
// ---------- reading the roman numeral back out of an id (replaces toSkillRoman(numFromSkillId(id)) at render time) ----------
// This is what renderPanelHtml (script_letter_of_records.js) should call now instead of chaining
// toSkillRoman(numFromSkillId(id)) — the numeral is already sitting inside the id from the
// moment it was minted, so this just reads it out rather than recomputing it.
// Backward-compatible with ids minted BEFORE this merge (the older two-part "s<N>_<random>"
// shape, with no embedded roman segment): if the middle roman segment isn't there, this falls
// back to computing it the old way, so a save file from before this change still displays
// correctly — it just wasn't minted with the numeral pre-baked in.
function romanFromSkillId(id){
  const m = /^s\d+_([a-z]+)_/.exec(String(id||''));
  if(m) return m[1];
  const num = numFromSkillId(id);
  return num != null ? toSkillRoman(num) : '';
}




// ============ GROUP 5 — Graduation backstop guard (anti-cheat) (was 3.8) ============
// ---------- 3.8 — graduation backstop guard ----------
// Hard code-level guard: a skill can only enter "Skills & Abilities" once it has
// actually graduated (PASSED 90% in "Learning" — strictly greater than 90, not merely reached
// it) — never the moment training starts, and never just because the AI decided to add it
// directly. The system prompt already tells the model not to do this, but the background model
// does it anyway from time to time, which is what causes the same technique to show up both as
// a 10%/16%/44%/90% bar in "Learning" AND as a fully-usable entry in "Skills & Abilities" at
// the same time. This strips any proposed list_add to "Skills & Abilities" that names something
// still at 90% or below in "Learning" — checking BOTH the sheet as it stood before this turn
// AND this turn's own proposed Learning changes (a skill can be added to Learning at, say, 10%
// and to Skills & Abilities in the very same response — the old panel alone wouldn't catch
// that, since the entry didn't exist yet before this turn). promoteMasteredSkills() is the only
// thing allowed to move an entry across once it actually passes 90%.
// (normalizeSkillLabel is also relied on by listedAbilityNames in the Inventory section above,
// which is why this whole guard block sits after Inventory rather than before it.)
function normalizeSkillLabel(s){
  return String(s||'')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ') // drop parenthetical notes like "(Innate Power)"
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
// ---------- identity-preserving comparator (bug fix) ----------
// normalizeSkillLabel is intentionally loose — it strips ALL parenthetical content so that
// mention/graduation checks aren't thrown off by a tag the player would never type themselves.
// That looseness is wrong, though, for any check that's deciding whether two SHEET ENTRIES are
// the same entry: "Fireball" and "Fireball (Fusion)" are two genuinely different abilities (one
// never consumes the other — see 3.11), but normalizeSkillLabel collapses them to the identical
// string. Used against normalizeSkillLabel, that collision previously caused two separate bugs:
// a freshly-graduated entry silently vanishing because it looked like a pre-existing duplicate
// (promoteMasteredSkills, 3.6), and a legitimately-owned entry getting deleted because an
// unrelated, still-in-progress Learning entry merely shared a base name (repairDuplicateSkills,
// 3.7). This keeps parentheses in place (only lowercasing/trimming/collapsing whitespace) so a
// reserved or fusion tag remains part of an entry's identity, while still tolerating harmless
// case/punctuation/whitespace drift between turns. Any check comparing two SHEET entries for
// sameness should use this; normalizeSkillLabel stays reserved for "does the player's own text
// mention this skill" style loose matching, where stripping the tag is correct.
function normalizeSkillIdentity(s){
  return String(s||'')
    .toLowerCase()
    .replace(/[^a-z0-9()\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function guardSkillGraduation(data, panel){
  if(!data || !data.categories) return data;
  // Bug fix — cross-guard dependency: this guard's "everInLearning"/"inProgress" picture is
  // built from THIS TURN'S OWN proposed Learning kv update, which is only trustworthy once
  // guardSkillProgress (5.2) has already screened it — that's the guard that strips a bogus,
  // un-earned percentage (no genuine study/practice phrase behind it) out of the same `data`
  // object. Every call site in this codebase happens to invoke guardSkillProgress immediately
  // before guardSkillGraduation, but nothing enforced that ordering — a future or third-party
  // call site invoking this guard on its own would let an unearned Learning percentage (e.g.
  // Learning:{"X":"95%"} with no practice phrase behind it, proposed in the same response as
  // Skills & Abilities:{list_add:["X"]}) sail through as "already passed 90%, so not still
  // learning" and "has come through Learning", graduating a brand-new ability with zero actual
  // training. Rather than trust caller ordering, screen it here too if it hasn't been already
  // (guardSkillProgress marks `data` once it has run, so this is a no-op — not a double
  // application — on every normal call site).
  if(data && !data.__skillProgressScreened){
    console.warn('[skill guard] guardSkillGraduation ran before guardSkillProgress had screened this update — screening now defensively');
    guardSkillProgress(data, panel, '', false);
  }
  const learningKey = panel && panel.categories ? findExistingKey(panel.categories, 'Learning') : null;
  const learningCat = learningKey ? panel.categories[learningKey] : null;
  // Start from the sheet as it stood before this turn.
  // Identity-preserving keys (see normalizeSkillIdentity above) throughout this guard — a
  // proposed plain "Fireball" must never be blocked or waved through just because an unrelated
  // "Fireball (Fusion)" happens to sit in Learning or Skills & Abilities under the same base name.
  const merged = {}; // identity-normalized label -> percentage number
  if(learningCat && learningCat.type === 'kv'){
    for(const [k,v] of Object.entries(learningCat.data)){
      const n = parseInt(String(v).trim(), 10);
      if(!isNaN(n)) merged[normalizeSkillIdentity(k)] = n;
    }
  }
  // Overlay this turn's own proposed Learning changes (new entries and updates alike) — these
  // take precedence since they reflect what the sheet will actually be after this update.
  const dataLearningKey = findExistingKey(data.categories, 'Learning');
  const dataLearningUpdate = dataLearningKey ? data.categories[dataLearningKey] : null;
  if(dataLearningUpdate && dataLearningUpdate.kv && typeof dataLearningUpdate.kv === 'object'){
    for(const [k,v] of Object.entries(dataLearningUpdate.kv)){
      const n = parseInt(String(v).trim(), 10);
      if(!isNaN(n)) merged[normalizeSkillIdentity(k)] = n;
    }
  }
  const inProgress = Object.entries(merged).filter(([,n]) => n <= 90).map(([k]) => k).filter(Boolean);
  // Everything that has EVER existed in Learning — in-progress and already-mastered alike,
  // this turn or before. A skill has to show up here to count as having "come through"
  // Learning at some point in play.
  const everInLearning = Object.keys(merged).filter(Boolean);
  // Anything already sitting in Skills & Abilities is pre-existing/legitimate (world seeding
  // via seedSkillsFromLore, or something that graduated correctly in the past) — this guard
  // only needs to catch BRAND-NEW proposed entries, not re-flag ones already on the sheet.
  const skillsKeyExisting = panel && panel.categories ? findExistingKey(panel.categories, 'Skills & Abilities') : null;
  const skillsCatExisting = skillsKeyExisting ? panel.categories[skillsKeyExisting] : null;
  const alreadyOwned = (skillsCatExisting && skillsCatExisting.type === 'list' && Array.isArray(skillsCatExisting.data))
    ? skillsCatExisting.data.map(normalizeSkillIdentity).filter(Boolean)
    : [];
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!/^skills?(\s|&|$)/i.test(catName.trim())) continue;
    if(!catUpdate || !Array.isArray(catUpdate.list_add)) continue;
    catUpdate.list_add = catUpdate.list_add.filter(it=>{
      const norm = normalizeSkillIdentity(it);
      const stillLearning = inProgress.some(k => norm===k);
      if(stillLearning){
        console.warn(`[skill guard] blocked "${it}" from entering Skills & Abilities — still in Learning at 90% or below`);
        return false;
      }
      const alreadyOnSheet = alreadyOwned.some(k => norm===k);
      if(alreadyOnSheet) return true; // not actually new — leave it alone
      // Brand-new entry that was never in Learning at all (this turn or before), and isn't
      // already owned. Training always has to pass through Learning first during play — the
      // only other legitimate way to own a skill is world-creation seeding (seedSkillsFromLore),
      // which never runs through this guard, so anything reaching here is the AI trying to grant
      // an ability directly (e.g. "buying the book grants the power"). Block it.
      const everPassedThroughLearning = everInLearning.some(k => norm===k);
      if(!everPassedThroughLearning){
        console.warn(`[skill guard] blocked "${it}" from entering Skills & Abilities — never appeared in Learning first`);
        return false;
      }
      return true;
    });
    if(catUpdate.list_add.length === 0) delete catUpdate.list_add;
  }
  return data;
}




// ============ GROUP 6 — Save-file cleanup / migration (3.5, then 3.3, then 3.7) (was 3.5, 3.3, 3.7) ============
// ---- 7a (was 3.5) — legacy structural migration ----
// ---------- 3.5 — one-time structural migration for older saves ----------
// Earlier versions tracked "Skills & Abilities" as a percentage kv category, and let the AI
// freely invent a separate list category for owned techniques (e.g. "Jutsu & Techniques").
// The current design splits these into two fixed categories: "Learning" (kv, in-progress
// percentage tracking, only appears once training actually starts) and "Skills & Abilities"
// (list, the permanent definitive record of everything the character can actually use). This
// folds any old-style data into the new shape the first time an old save is loaded.
function migrateSkillCategoryNames(panel){
  if(!panel || !panel.categories) return false;
  let changed = false;
  const oldSkillsKey = findExistingKey(panel.categories, 'Skills & Abilities');
  if(oldSkillsKey && panel.categories[oldSkillsKey].type === 'kv'){
    const oldCat = panel.categories[oldSkillsKey];
    const oldData = oldCat.data || {};
    if(Object.keys(oldData).length){
      const learningKey = findExistingKey(panel.categories, 'Learning') || 'Learning';
      if(!panel.categories[learningKey]) panel.categories[learningKey] = { type:'kv', data:{}, ids:{} };
      const learningCat = panel.categories[learningKey];
      if(!learningCat.ids) learningCat.ids = {};
      for(const [k,v] of Object.entries(oldData)){
        const existingK = findExistingKey(learningCat.data, k);
        const targetK = existingK || k;
        learningCat.data[targetK] = v;
        // carries the entry's existing ID across the migration rather than minting a fresh
        // one, so its identity survives the schema change intact. A freshly-minted id here
        // uses the numbered Skills/Learning scheme (genSkillId), not the old bare genId(),
        // so an old-style save gets its first "#N" number the moment it's touched by this
        // migration rather than needing a second pass from migrateLegacySkillIds.
        learningCat.ids[targetK] = learningCat.ids[targetK] || (oldCat.ids && oldCat.ids[k]) || genSkillId(panel);
      }
    }
    delete panel.categories[oldSkillsKey];
    changed = true;
  }
  const jutsuKey = Object.keys(panel.categories).find(k => /^jutsu/i.test(k.trim()));
  if(jutsuKey){
    const jutsuCat = panel.categories[jutsuKey];
    const skillsKey = findExistingKey(panel.categories, 'Skills & Abilities') || 'Skills & Abilities';
    if(!panel.categories[skillsKey]) panel.categories[skillsKey] = { type:'list', data:[], ids:[] };
    const skillsCat = panel.categories[skillsKey];
    if(!Array.isArray(skillsCat.ids)) skillsCat.ids = [];
    if(jutsuCat.type === 'list'){
      (jutsuCat.data||[]).forEach((it,i)=>{
        if(!skillsCat.data.includes(it)){
          skillsCat.data.push(it);
          skillsCat.ids.push((jutsuCat.ids && jutsuCat.ids[i]) || genSkillId(panel));
        }
      });
    }else if(jutsuCat.type === 'kv'){
      Object.entries(jutsuCat.data||{}).forEach(([k,v])=>{
        const entry = `${k}: ${v}`;
        if(!skillsCat.data.includes(entry)){
          skillsCat.data.push(entry);
          skillsCat.ids.push((jutsuCat.ids && jutsuCat.ids[k]) || genSkillId(panel));
        }
      });
    }
    delete panel.categories[jutsuKey];
    changed = true;
  }
  return changed;
}

// ---- 7b (was 3.3) — legacy id migration ----
// ---------- 3.3 — one-time upgrade path for legacy (pre-numbered-scheme) ids ----------
// Any Skills & Abilities or Learning id that predates this scheme
// (a plain genId() string, carrying no number of its own) gets replaced in place with a
// proper numbered id. Learning is walked first and Skills & Abilities second so that, on
// the very first load after this upgrade ships, entries are numbered in a deterministic,
// repeatable order — order has no semantic meaning here since numbers are never
// reassigned once handed out.
function migrateLegacySkillIds(panel){
  if(!panel || !panel.categories) return false;
  let changed = false;
  const learningKey = findExistingKey(panel.categories, 'Learning');
  const learningCat = learningKey ? panel.categories[learningKey] : null;
  // Bug fix: previously assumed .data existed the moment .type matched, with no fallback — a
  // corrupted or partially-migrated save (type correct, data missing/undefined) threw here
  // instead of degrading gracefully. Same fix mirrored below for Skills & Abilities' .data/.ids.
  if(learningCat && learningCat.type === 'kv'){
    if(!learningCat.data || typeof learningCat.data !== 'object') learningCat.data = {};
    if(!learningCat.ids) learningCat.ids = {};
    for(const k of Object.keys(learningCat.data)){
      const id = learningCat.ids[k];
      if(id && numFromSkillId(id) != null) continue; // already a proper numbered id
      learningCat.ids[k] = genSkillId(panel);
      changed = true;
    }
  }
  const skillsKey = findExistingKey(panel.categories, 'Skills & Abilities');
  const skillsCat = skillsKey ? panel.categories[skillsKey] : null;
  if(skillsCat && skillsCat.type === 'list'){
    if(!Array.isArray(skillsCat.data)) skillsCat.data = [];
    if(!Array.isArray(skillsCat.ids)) skillsCat.ids = [];
    for(let i=0;i<skillsCat.data.length;i++){
      const id = skillsCat.ids[i];
      if(id && numFromSkillId(id) != null) continue; // already a proper numbered id
      skillsCat.ids[i] = genSkillId(panel);
      changed = true;
    }
  }
  return changed;
}

// ---- 7c (was 3.7) — duplicate-cleanup repair ----
// ---------- 3.7 — duplicate-cleanup repair ----------
// One-time repair for saves affected by a past bug where a skill could get added to Skills &
// Abilities while still sitting at 90% or below in Learning (guardSkillGraduation now prevents
// this going forward — see its comment above). Removes any Skills & Abilities entry that still
// has a matching not-yet-passed-90% Learning entry, so a skill in progress no longer also shows
// up as already mastered. Uses the same loose-label matching as the guard itself.
function repairDuplicateSkills(panel){
  if(!panel || !panel.categories) return false;
  const learningKey = findExistingKey(panel.categories, 'Learning');
  const learningCat = learningKey ? panel.categories[learningKey] : null;
  if(!learningCat || learningCat.type !== 'kv') return false;
  const inProgress = Object.entries(learningCat.data)
    .filter(([,v]) => { const n = parseInt(String(v).trim(), 10); return !isNaN(n) && n <= 90; })
    .map(([k]) => normalizeSkillIdentity(k))
    .filter(Boolean);
  if(!inProgress.length) return false;
  let changed = false;
  const skillsKey = findExistingKey(panel.categories, 'Skills & Abilities');
  const skillsCat = skillsKey ? panel.categories[skillsKey] : null;
  if(!skillsCat || skillsCat.type !== 'list') return false;
  if(!Array.isArray(skillsCat.ids)) skillsCat.ids = [];
  const keptData = [], keptIds = [];
  skillsCat.data.forEach((it, i)=>{
    // Identity-preserving comparison (see normalizeSkillIdentity above) — an owned, mastered
    // "Ice Spike" must never be deleted just because an unrelated, still-in-progress
    // "Ice Spike (Fusion)" happens to share a base name in Learning.
    const norm = normalizeSkillIdentity(it);
    const stillLearning = inProgress.some(k => norm===k);
    if(stillLearning){ changed = true; return; }
    keptData.push(it);
    keptIds.push(skillsCat.ids[i]);
  });
  if(changed){ skillsCat.data = keptData; skillsCat.ids = keptIds; }
  return changed;
}






// ============ GROUP 7 — IMPORT: importing a file/story into or as a world ============
// No new functions here — this documents an existing guarantee rather than adding new
// code. When a story/file is imported into an existing world, OR a file is imported to
// CREATE a new world (its text feeding seedSkillsFromLore the same way hand-typed lore
// does — see Group 2), the Skills & Abilities / Learning data that results is brought
// into line with the rules THIS codebase defines, not whatever structure or logic the
// source it was imported from may have used.
//
// This is enforced by the Group 7 repair/migration functions above, run on load, plus
// one sibling that lives down in the Learning section (5.1, repairDuplicateLearningKeys)
// because it operates on Learning's data shape specifically:
//   - migrateSkillCategoryNames  (7a) — folds an old-style percentage-based Skills &
//     Abilities category, or a free-form "Jutsu & Techniques"-style list, into the
//     current fixed Skills & Abilities (list) / Learning (kv) split.
//   - migrateLegacySkillIds      (7b) — gives every entry a proper numbered id under
//     THIS scheme (genSkillId/numFromSkillId), regardless of what id scheme (or none)
//     the imported data arrived with.
//   - repairDuplicateSkills      (7c) — removes an entry that's listed as mastered in
//     Skills & Abilities while an unfinished duplicate of it also still sits in Learning,
//     a state this codebase's own guards (Group 5) never allow to be created going
//     forward, but an import could still bring in from elsewhere.
//   - repairDuplicateLearningKeys (Section 5.1) — merges Learning entries that are the
//     same skill under two slightly different names into one, keeping the higher
//     percentage — another state an import could introduce that this codebase's own
//     merge logic wouldn't create on its own.
// Together, these mean an imported world's Skills & Abilities / Learning sheet ends up
// obeying this file's rules (the numbering scheme, the list/kv split, the 90% graduation
// threshold, one-entry-per-skill) rather than carrying over whatever the source used.




// ============ GROUP 8 — Innate Power / Affinity restriction (was 3.12) ============
// ---------- 3.12 — Innate Power / Affinity: world-creation only, never chat-created ----------
// Hard code-level guard: "(Innate Power)" and "(Affinity)" are reserved tags handed out exactly
// once, at world creation, by seedSkillsFromLore above, from the world's own setup text — the
// live story AI never gets to hand out either one mid-play, no matter what the story narrates
// (a mid-story "awakening" still logs as a normal, untagged Skills & Abilities entry instead).
// Strips any proposed Skills & Abilities entry carrying either reserved tag from every normal
// per-turn/resync/memory-sync update. seedSkillsFromLore itself calls mergePanelUpdate directly
// and never passes through this guard (or any of the others in this pipeline), so world-creation
// time is the only path that can ever actually add one of these.
// Bug fix: was strictly end-anchored (`...\)\s*$`), so a malformed tag with any stray trailing
// character — "Shadow Manipulation (Innate Power)." with just a trailing period — slipped past
// undetected, with no backstop equivalent to isFusedSkillKey's. Now tolerates trailing
// punctuation after the closing paren, same fix as isFusedSkillKey above.
const RESERVED_SKILL_TAG_RE = /\(\s*(innate\s*power|affinity)\s*\)[\s.,!?;:]*$/i;
function guardInnateAffinityChatRestriction(data){
  if(!data || !data.categories) return data;
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !Array.isArray(catUpdate.list_add) || !/^skills?(\s|&|$)/i.test(String(catName).trim())) continue;
    catUpdate.list_add = catUpdate.list_add.filter(it=>{
      if(RESERVED_SKILL_TAG_RE.test(String(it||'').trim())){
        console.warn(`[innate/affinity guard] blocked "${it}" — Innate Power and Affinity entries can only be set at world creation, never by the story AI mid-chat`);
        return false;
      }
      return true;
    });
    if(catUpdate.list_add.length === 0) delete catUpdate.list_add;
    if(Object.keys(catUpdate).length === 0) delete data.categories[catName];
  }
  return data;
}





// ################################################################################
// SECTION 4 — SKILLS & ABILITIES — CORE LIST & OPERATIONS
// The actual per-world Skills & Abilities / Learning list, and the two things a player
// does directly to entries on it: deleting one, and fusing two into a new one. Everything
// that guards, migrates, or seeds this list lives in Section 3 above instead.
// ################################################################################

// ============ GROUP 1 — The Skills & Abilities / Learning list itself ============
// No new logic here — this documents the actual data these two categories live in, since
// every other group in Section 3 and here in Section 4 reads from or writes to it.
//
// Each WORLD has its own separate panel (see getPanel(world.id) throughout this file), and
// each panel carries its own independent "Skills & Abilities" (type: 'list') and "Learning"
// (type: 'kv') categories — nothing is shared or global across worlds. Two different worlds
// can have a same-named skill sitting at completely different states (mastered in one,
// still at 40% in another, or not existing at all in a third) because they're backed by
// entirely separate data.
//
// This list keeps updating itself over the course of play — it isn't set once and left
// alone. Every confirmed turn runs through mergePanelUpdate (script_chatroom.js) with
// whatever the background model proposes for these categories, filtered through the guards
// documented in Section 3 (item-vs-power routing, the graduation backstop, the anti-cheat
// guard, fusion's own routing, the innate/affinity restriction) before anything is actually
// written. So the shape people interact with is: one list + one kv table, per world,
// continuously merged into turn after turn, with Section 3's guards acting as the gate on
// what's allowed to land in it.


// ============ GROUP 2 — Per-entry delete (was 3.4) ============
// ---------- 3.4 — per-entry delete for Skills & Abilities (the ✕ on a chip) ----------
// Removes exactly one entry, matched by its own permanent hidden id (never by position or
// text) — same targeting approach as every other id-based lookup in this file, and mirrors
// deleteInventoryItemById in script_inventory_equip.js. Learning entries are untouched by
// this (they haven't graduated yet, so there's nothing permanent there to delete); this only
// ever removes from the permanent Skills & Abilities list itself.
// Caller (the panelContent click handler in script_letter_of_records.js) is responsible for
// calling savePanel and repainting afterward — this function only mutates the in-memory panel.
function deleteSkillEntryById(panel, id){
  if(!panel || !panel.categories || !id) return false;
  const skillsKey = findExistingKey(panel.categories, 'Skills & Abilities');
  const skillsCat = skillsKey ? panel.categories[skillsKey] : null;
  if(!skillsCat || skillsCat.type !== 'list' || !Array.isArray(skillsCat.ids)) return false;
  const idx = skillsCat.ids.indexOf(id);
  if(idx === -1) return false;
  // Bug fix: ids and data are two parallel arrays kept in sync by convention only — nothing
  // enforced that. If they were ever to drift out of sync (a partial migration, an earlier bug,
  // a hand-edited save), blindly splicing data at the same idx silently deleted the WRONG entry
  // instead of failing loudly. Refuse rather than guess.
  if(!Array.isArray(skillsCat.data) || idx >= skillsCat.data.length){
    console.warn(`[skill delete] ids/data out of sync for Skills & Abilities (id index ${idx}, data length ${skillsCat.data ? skillsCat.data.length : 'n/a'}) — refusing to delete to avoid removing the wrong entry`);
    return false;
  }
  skillsCat.ids.splice(idx, 1);
  skillsCat.data.splice(idx, 1);
  return true;
}




// ============ GROUP 3 — Fusion (was 3.11) ============
// Fusion never consumes its sources — fusing two Skills & Abilities entries (or one Innate
// Power/Affinity entry with a regular skill) leaves both fully intact and just produces a
// brand-new entry alongside them. That new entry always starts life in "Learning", never
// straight in "Skills & Abilities", and — per guardSkillProgress's isFusedSkillKey check in
// Section 5.2 below — climbs at a flat +5% per confirmed study session instead of the normal
// +10% a fresh Learning entry gets, for the rest of its training. It's tagged " (Fusion)" (an
// exact suffix, same convention as "(Innate Power)"/"(Affinity)") so that reduced rate is
// recognizable from the name alone, with no separate flag needed anywhere on the sheet, and it
// gets its own freshly-minted "#N"/"(i)" id via genSkillId, same as any other new Learning entry.
// Hard code-level guard: fusion only ever fires when the player's OWN last message both shows
// genuine combine/fuse intent AND names, in full (not a fuzzy word-overlap match — the real,
// exact name), at least two of the character's own already-owned Skills & Abilities entries.
// Anything short of that — a vague "let's see what these two powers could do together", or
// naming only one entry, or naming two entries with no fuse/combine word at all — never creates
// a "(Fusion)" entry; guardSkillProgress's own gate (Section 5.2) independently blocks a
// brand-new fused entry from being created without this being armed, so this function's real
// job is everything else: recognizing a genuine fusion attempt, redirecting a misrouted attempt
// to drop a fused result straight into "Skills & Abilities" back where it belongs, protecting
// the source entries from being removed in that same turn's update — and, notably, NEVER trusting
// the background model's own guessed name for the result. Instead it queues panel.pendingFusion
// (sources + a handful of name options built from those sources' own names, see
// buildFusionNameOptions below) for the chat UI to present as an inline picker (see
// attachFusionPromptIfPending/resolveFusionChoice in script_chatroom.js) — the actual Learning
// entry, under whichever name the player picks or types, is only ever created once they answer.
const FUSE_TRIGGER_RE = /\b(fuse|fusing|fused|fusion|combin(?:e|ing|ed)|merg(?:e|ing|ed))\b/i;
// Bug fix: was a strictly end-anchored `...\)\s*$` — any stray trailing character (a period, a
// bit of punctuation the model tacks on) defeated detection entirely, since `$` requires the
// closing paren (plus whitespace) to be the literal last thing in the string. Now tolerates
// trailing punctuation after the tag as well as trailing whitespace, so "X (Fusion)." still
// matches. (A stray trailing WORD, as opposed to punctuation, is a rarer case this alone won't
// catch — see isFusedSkillKey's own backstop at 3.8's "never appeared in Learning" check, which
// still applies regardless.)
function isFusedSkillKey(k){
  return /\(\s*fusion\s*\)[\s.,!?;:]*$/i.test(String(k||'').trim());
}
// Full, exact-name match (parenthetical tags stripped via normalizeSkillLabel) rather than the
// looser word-set matching the claim-checker in Section 6 uses — fusion is a rarer, more
// consequential action, so it asks for the skill's real full name to actually appear in the
// player's own text, not just a handful of overlapping words.
function skillFullNameInText(label, text){
  const name = normalizeSkillLabel(label);
  if(!name) return false;
  return String(text||'').toLowerCase().replace(/\s+/g,' ').includes(name);
}
// Which of the character's already-owned Skills & Abilities entries (never a still-in-progress
// Learning entry — fusion sources have to be fully graduated/owned already) the player's own
// message names in full. Returns the matching entries' exact on-sheet labels.
function namedOwnedSkillsInText(panel, text){
  const skillsKey = panel && panel.categories ? findExistingKey(panel.categories, 'Skills & Abilities') : null;
  const skillsCat = skillsKey ? panel.categories[skillsKey] : null;
  if(!skillsCat || skillsCat.type !== 'list' || !Array.isArray(skillsCat.data)) return [];
  return skillsCat.data.filter(label => skillFullNameInText(label, text));
}
// Strips a source entry's own reserved/fusion suffix (if any) to get its plain display name,
// for combining into a NEW fused name — a fused ability made from "Ice Spike" and "Fire
// Affinity (Affinity)" should suggest "Ice Spike Fire Affinity", not "Ice Spike Fire Affinity
// (Affinity)" (the tag belongs to the source's own identity, not the new entry's).
function skillBaseName(label){
  return String(label||'').trim().replace(/\s*\(\s*(?:fusion|innate\s*power|affinity)\s*\)\s*$/i, '').trim();
}
// ---------- fusion naming — build player-facing name options for a new fused entry ----------
// Rather than trust whatever name the background model guesses for a fused result (which is
// invisible to the player until it's already on the sheet), the player is asked to pick the new
// entry's name themselves — see guardSkillFusion below and the chat-bubble picker wired up in
// script_chatroom.js's renderMsg/attachFusionPromptIfPending. Every option offered here is built
// directly from the two (or more) source names the player actually named, so every option
// genuinely "contains both of their names" as requested, rather than being an unrelated
// invented name. Only the first two named sources drive the permutations below — fusion only
// ever requires two, and more than that would produce an unwieldy number of combinations — but
// every named source still appears, spelled out in full, in the picker's own heading text.
function buildFusionNameOptions(sourceLabels){
  const bases = (sourceLabels||[]).map(skillBaseName).filter(Boolean);
  if(bases.length < 2) return [];
  const [a, b] = bases;
  const wordsA = a.split(/\s+/).filter(Boolean);
  const wordsB = b.split(/\s+/).filter(Boolean);
  const firstA = wordsA[0], lastB = wordsB[wordsB.length-1];
  const options = [
    `${a} ${b}`,
    `${b} ${a}`,
    `${firstA} ${lastB}`,
    `${a}-${b}`
  ];
  // De-dupe (short source names can make two of the templates above collide) while keeping order.
  const seen = new Set();
  return options.filter(o=>{
    const key = o.toLowerCase();
    if(seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 4);
}
// isResync: during a rewind/regenerate resync (see script_chatroom.js's resync path) a genuinely
// NEW fusion can never be armed from that pass — same conservative "never invent" stance
// guardSkillProgress's own fusionArmed already takes for the identical reason (a resync log
// window can easily contain an old fuse/combine phrase describing something that already
// happened and was already resolved, not a fresh request) — this guard still runs during a
// resync purely to redirect/strip anything mis-shaped the resync pass proposed.
function guardSkillFusion(data, panel, playerText, isResync){
  if(!data || !data.categories) return data;
  const named = namedOwnedSkillsInText(panel, playerText);
  const armed = !isResync && FUSE_TRIGGER_RE.test(String(playerText||'')) && named.length >= 2;
  let fusionRequested = false;
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !/^skills?(\s|&|$)/i.test(String(catName).trim())) continue;
    // A fused result never lands directly in Skills & Abilities, and — per the player-naming
    // flow below — never lands automatically in Learning under the AI's own guessed name either.
    // This loop's job now is just (a) recognizing that a fusion was attempted, so the player can
    // be prompted to name it themselves, and (b) stripping the AI's guessed name out of the
    // proposed update so it can never land on the sheet under a name the player never chose.
    if(Array.isArray(catUpdate.list_add)){
      catUpdate.list_add = catUpdate.list_add.filter(it=>{
        if(!isFusedSkillKey(it)) return true;
        if(!armed){
          console.warn(`[fusion guard] blocked new Skills & Abilities entry "${it}" — tagged (Fusion) but no combine/fuse phrase naming two full existing Skills & Abilities entries was found in the player's last message`);
        }else{
          fusionRequested = true;
        }
        return false;
      });
      if(catUpdate.list_add.length === 0) delete catUpdate.list_add;
    }
    // Fusion never consumes its sources: strip any list_remove this same turn that targets one
    // of the exact entries the player just named to fuse — a source stays fully owned and
    // usable no matter how many times it goes into a fusion.
    if(armed && Array.isArray(catUpdate.list_remove)){
      catUpdate.list_remove = catUpdate.list_remove.filter(it=>{
        const isSource = named.some(n => normalizeSkillLabel(n) === normalizeSkillLabel(it));
        if(isSource) console.warn(`[fusion guard] blocked removal of "${it}" — fusion sources are never consumed`);
        return !isSource;
      });
      if(catUpdate.list_remove.length === 0) delete catUpdate.list_remove;
    }
    if(Object.keys(catUpdate).length === 0) delete data.categories[catName];
  }
  // Fusion is considered requested from the player's own message alone — the AI doesn't have to
  // have echoed a (Fusion)-tagged list_add this turn at all for the player's intent to register;
  // relying on that would only ever show the naming prompt when the background model happened to
  // notice the fuse attempt on its own, instead of every time the player actually asks for one.
  if(armed) fusionRequested = true;
  // Never overwrite an already-pending fusion request that the player hasn't answered yet — one
  // outstanding naming prompt at a time. panel is mutated directly (not via `data`/mergePanelUpdate)
  // since this is UI-facing state, not a sheet category; every caller already persists `panel`
  // via savePanel right after these guards run, so this rides along with that same save.
  if(fusionRequested && panel && !panel.pendingFusion){
    panel.pendingFusion = {
      id: 'fuse_' + Math.random().toString(36).slice(2, 9),
      sources: named.slice(),
      nameOptions: buildFusionNameOptions(named),
      ts: Date.now()
    };
  }
  return data;
}





// SECTION 5 — LEARNING
// In-progress percentage tracking for skills not yet mastered. Duplicate-key cleanup,
// the study/practice trigger patterns, and the percentage-progress guard (a confirmed
// study phrase naming the skill = a flat +10%, capped at 100 and never trusted from the
// AI's own guessed increment). A skill graduates OUT of here via promoteMasteredSkills
// in the Skills & Abilities sections (3/4) above once it passes 90%.
// ################################################################################


// ---------- 5.1 — one-time repair for duplicate Learning keys ----------
// Repair for saves affected by a past bug where the AI could name the same Learning
// entry slightly differently between turns ("Basic Chakra-Conduction Theory" vs
// "Basic-Conduction Theory") and end up with two separate bars for what's really one skill —
// mergePanelUpdate's kv merge now catches this going forward via fuzzy key matching (see
// findFuzzyExistingKey, defined in script_chatroom.js), but this cleans up any duplicate pair
// already sitting on the sheet: keeps the higher of the two percentages (the more advanced one
// reflects real progress) under the more descriptive of the two names, and drops the other.
function repairDuplicateLearningKeys(panel){
  if(!panel || !panel.categories) return false;
  const learningKey = findExistingKey(panel.categories, 'Learning');
  const cat = learningKey ? panel.categories[learningKey] : null;
  if(!cat || cat.type !== 'kv') return false;
  if(!cat.ids) cat.ids = {};
  let changed = false;
  const keys = Object.keys(cat.data);
  for(let i=0; i<keys.length; i++){
    const k = keys[i];
    if(!(k in cat.data)) continue;
    for(let j=i+1; j<keys.length; j++){
      if(!(k in cat.data)) break; // k itself got merged away into an earlier k2 this pass —
      // stop comparing against it, or a later fuzzy match could reassign cat.data[k] and
      // resurrect the very entry that was just deleted.
      const k2 = keys[j];
      if(!(k2 in cat.data)) continue;
      if(!findFuzzyExistingKey({ [k]: cat.data[k] }, k2)) continue;
      const n1 = parseInt(String(cat.data[k]).trim(), 10);
      const n2 = parseInt(String(cat.data[k2]).trim(), 10);
      const keepKey = k.length >= k2.length ? k : k2;
      const dropKey = keepKey === k ? k2 : k;
      const bestVal = Math.max(isNaN(n1)?0:n1, isNaN(n2)?0:n2);
      cat.data[keepKey] = bestVal + '%';
      delete cat.data[dropKey];
      // the surviving key keeps its own existing ID untouched; the dropped duplicate's ID is
      // simply discarded along with it — one skill, one ID, no matter which of the two
      // differently-worded keys the AI happened to use most recently.
      delete cat.ids[dropKey];
      changed = true;
    }
  }
  return changed;
}


// ---------- 5.2 — percentage-progress guard ----------
// Hard code-level guard: a skill/ability percentage can only go UP (or be created)
// if the player's own last message actually shows them studying/practicing/learning it. Same
// reasoning as the currency guard above — without this, the background model tends to nudge
// skill percentages up on its own just because the story is continuing, even on turns where
// the player didn't actually do anything to earn the progress.
// Matches any percentage-shaped value the background model might send — a clean "45%", a
// decimal like "45.5%", or a bare number with no "%" at all like "45". Previously required
// an exact "\d{1,3}\s*%" shape, and anything that didn't match wasn't rejected — it was just
// let through with no check at all (see guardSkillProgress below), which made a slightly
// off-format value the easiest way to skip every safeguard in this section entirely.
const SKILL_PCT_RE = /^\d{1,3}(?:\.\d+)?\s*%?$/;
// Was requiring "i" to sit immediately next to the verb (only whitespace allowed between them),
// so "I started learning", "I began training", "I keep practicing", "I decided to study" all
// failed to match — the verb has to be the very next word. That silently blocked brand-new
// "Learning" entries (and progress on existing ones) any time the player phrased it with so
// much as one word in between. Fix: allow up to 3 intervening words between "i" and the verb,
// with a negative lookahead so a negation word in that gap (not/never/refuse/avoid/stop/quit/
// skip/can't/won't/wouldn't/don't/didn't) correctly blocks the match instead of "I refuse to
// train" or "I decided not to study" false-triggering progress.
// "'d" is deliberately NOT in the ve/m contraction group below — "I'd" is ambiguous between
// "I had" and "I would", and letting it stand in for "I did" let a wish/hypothetical like
// "I'd love to study Fireball Jutsu" wrongly count as confirmed practice.
// Intervening-word window widened from 3 to 6: natural phrasing like "I spent the rest of the
// evening training" or "I sat down and quietly began studying" pushes the actual verb past 3
// words from "I" fairly easily, and each of those was silently failing to match before — same
// gap the {0,3} widening (from an original 0) was already fixing, just not far enough.
// Verb list widened past stud/train/practic (already present) to also cover perform, hone,
// grind, meditat(e), spar, and exercis(e) — more of the words a player naturally reaches for
// when describing focused effort on a skill, so the same practice-phrase bar isn't effectively
// gated on guessing one specific verb.
const PRACTICE_TRIGGER_RE = /\bi\b(?:'|’)?(?:ve|m)?(?:\s+(?!(?:not|never|n't|refuse\w*|avoid\w*|stop\w*|quit\w*|skip\w*|can'?t|won'?t|wouldn'?t|don'?t|didn'?t)\b)\w+){0,6}\s*\b(?:stud(?:y|ied|ying)|open(?:ed|ing)?|read(?:ing)?|learn(?:ed|t|ing)?|practic(?:e|ed|ing)|train(?:ed|ing)?|drill(?:ed|ing)?|rehears(?:e|ed|ing)|work(?:ed|ing)?\s*on|review(?:ed|ing)?|go(?:es)?\s*over|perform(?:ed|ing|s)?|hone(?:d|ing)?|grind(?:ed|ing)?|meditat(?:e|ed|ing)|spar(?:red|ring)?|exercis(?:e|ed|ing)?)\b/i;
// Normalizes a skill/label name for loose matching: lowercase, drop parenthetical notes,
// strip punctuation, collapse whitespace.
function skillLabelWords(s){
  return String(s||'')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(w => w.length >= 4); // ignore short/filler words (style, of, the, etc. mostly survive on purpose)
}


// A skill's percentage can only move if the player's own message actually names that specific
// skill — not just any skill. Without this, a single generic "I practiced" line was bumping
// EVERY percentage entry the background model happened to echo back in its update (often the
// whole Learning list, since models tend to restate unchanged fields), so skills the player
// never touched that turn still climbed. Requires at least one distinctive (4+ letter) word
// from the skill's own name to appear in the player's text.
function skillMentionedInText(skillKey, text){
  const words = skillLabelWords(skillKey);
  if(!words.length) return false;
  const norm = String(text||'').toLowerCase();
  return words.some(w => norm.includes(w));
}
function guardSkillProgress(data, panel, playerText, isResync, groundingText){
  if(!data || !data.categories) return data;
  const playerConfirmedPractice = PRACTICE_TRIGGER_RE.test(playerText || '');
  // Fusion (see Section 3.11 above): a brand-new "(Fusion)" entry is allowed to be CREATED this
  // turn in place of the normal study/practice-phrase gate below, but only when the player's own
  // message shows genuine fuse/combine intent and names, in full, at least two of the
  // character's own existing Skills & Abilities entries. This never applies during a resync
  // (isResync's own mention-based check already governs that path) and never grants ongoing
  // progress on a fused entry that already exists — once created, a fused entry climbs only via
  // the same confirmed study/practice phrase every other Learning entry needs, just at half the
  // normal step (see `step` below).
  const fusionArmed = !isResync && FUSE_TRIGGER_RE.test(String(playerText||'')) && namedOwnedSkillsInText(panel, playerText).length >= 2;
  for(const [catName, catUpdate] of Object.entries(data.categories)){
    if(!catUpdate || !catUpdate.kv || typeof catUpdate.kv !== 'object') continue;
    for(const [k, v] of Object.entries(catUpdate.kv)){
      if(!SKILL_PCT_RE.test(String(v).trim())) continue; // only gate percentage-style skill progress
      const existingCat = panel && panel.categories ? panel.categories[findExistingKey(panel.categories, catName) || catName] : null;
      const existingRaw = existingCat && existingCat.type==='kv' ? existingCat.data[findExistingKey(existingCat.data, k) || k] : null;
      const oldNum = existingRaw != null ? parseInt(String(existingRaw).trim(), 10) : null;
      // A "(Fusion)" entry always climbs at half the normal flat step — 5 instead of 10 — for
      // every turn of its life, including the turn it's first created.
      const step = isFusedSkillKey(k) ? 5 : 10;
      // During a rewind/regenerate resync this is correcting the sheet to match a branch that
      // no longer happened — that correction (often a DEcrease, undoing progress from a message
      // that just got deleted) has no reason to be backed by a fresh "I studied/practiced"
      // phrase in the post-rewind log, and forcing the flat +10%-per-practice-phrase rule here
      // would actively fight the correction instead of allowing it. Only the normal per-turn
      // forward-progress path needs the practice-phrase gate and the flat +10% step.
      // Still, a resync must not just trust whatever number the background pass proposed with
      // NO grounding at all — that let an unrelated periodic sync (which isn't actually
      // correcting a rewind) invent or bump progress out of thin air. Require the skill's own
      // name to actually appear somewhere in the resync's own log/memory text before accepting
      // the change; groundingText falls back to playerText when the caller doesn't pass one.
      if(isResync){
        const ground = groundingText != null ? groundingText : playerText;
        if(!skillMentionedInText(k, ground)){
          console.warn(`[skill guard] blocked resync change to ${catName}.${k} (${oldNum==null?'new entry':oldNum+'%'} -> ${v}) — "${k}" isn't mentioned anywhere in the resync's own log`);
          delete catUpdate.kv[k];
          continue;
        }
        catUpdate.kv[k] = String(Math.max(0, Math.min(100, isNaN(parseInt(String(v).trim(),10)) ? (oldNum||0) : parseInt(String(v).trim(),10)))) + '%';
        continue;
      }
      const mentionedThisSkill = playerConfirmedPractice && skillMentionedInText(k, playerText);
      // A brand-new "(Fusion)" entry (nothing existing on the sheet yet under this key) is
      // allowed through here even without a study/practice phrase, as long as fusion itself was
      // armed this turn (see fusionArmed above) — the fuse/combine action IS its creation event,
      // not a study session. Once it exists, though, it needs the normal study phrase like
      // anything else in Learning; this only ever bypasses the gate on the turn of creation.
      const isNewFusionCreation = oldNum == null && isFusedSkillKey(k) && fusionArmed;
      if(!mentionedThisSkill && !isNewFusionCreation){
        // Either no study/practice phrase this turn, or the phrase didn't name this particular
        // skill — either way this entry cannot move, no matter what the background model
        // proposed. Drop the proposed change entirely rather than trusting it.
        console.warn(`[skill guard] blocked ${catName}.${k} progress (${oldNum==null?'new entry':oldNum+'%'} -> ${v}) — ${playerConfirmedPractice ? `player's message didn't name "${k}"` : 'no study/practice phrase ("I studied/opened/read/learned/practiced/trained/...") in player\'s last message'}`);
        delete catUpdate.kv[k];
        continue;
      }
      // A confirmed study/practice phrase naming this exact skill was found (or this is a
      // brand-new fused entry being created) — force a flat, deterministic step for this turn
      // (+10 normally, +5 for a "(Fusion)" entry — see `step` above), capped at 100. Deliberately
      // never trusts the AI's own guessed increment (which drifted/varied), so one confirmed
      // study/fuse action for X always means exactly the same step for X, and nothing else.
      const base = (oldNum != null && !isNaN(oldNum)) ? oldNum : 0;
      catUpdate.kv[k] = Math.min(100, base + step) + '%';
    }
    if(Object.keys(catUpdate.kv).length === 0) delete catUpdate.kv;
  }
  // Marks this update object as having been screened, so guardSkillGraduation (3.8) can trust
  // its own view of this turn's Learning changes instead of re-deriving/duplicating this
  // guard's logic — see the bug-fix comment at the top of guardSkillGraduation.
  if(data) data.__skillProgressScreened = true;
  return data;
}



// ################################################################################
// SECTION 6 — PRE-SEND CLAIM CHECK: ABILITY / SKILL — fully manual, regex-only, no AI.
// GROUP 1 — read the whole input (the player's own message only, never narrator/story text)
// GROUP 2 — verb list, all forms (9 core verbs — action-flavor verbs like "struck",
//           "fired", "swung" are deliberately left out since the real name almost
//           always rides in on "using" right next to them anyway, e.g. "I struck
//           him using my Art Release Spear" — "using" is what gets checked)
// GROUP 3 — fusion verb list, all forms — only 5 base verbs: merge, unite, combine,
//           fuse, blend. Folded into the same verbRe as Group 2, so a fusion verb
//           ("I merge my Fireball and Ice Lance") runs through the identical
//           downstream flow (Groups 5-11) as any other claim verb — same sheet
//           lookup, same Learning block, same helping-verb/negative pass-through.
//           No separate fusion-specific logic; it rides the existing pipeline.
// GROUP 4 — verb match or pass: checks the verb against BOTH lists together — Group 2's
//           core verbs and Group 3's fusion verbs (folded into a single combined regex). A
//           verb from either list present → proceed to Group 5; no verb from either list
//           anywhere in userText → skip every group below entirely and let it pass right here.
// GROUP 5 — once a verb matches (whether from Group 2's core list or Group 3's fusion
//           list), check whether a skill/ability/Learning-shaped NAME is attached to it
//           at all — not yet whether that name is actually on the sheet (that's Group 7).
//           A name attached → proceed to the next step regardless of whether it turns
//           out to be real. No name attached → let it pass right here, skip every group
//           below. E.g. "I am using Fire Dragon Jutsu" → name attached, proceed. "I am
//           using a brush" → no name attached, pass. "I am combining water with oil" →
//           no name attached, pass. "I am combining Fire Dragon with Water Wave" → name
//           attached, proceed.
// GROUP 6 — the sheet's list: Skills & Abilities AND Learning both included, for the
//           CURRENT world only
// GROUP 7 — after finding the verb, look for the name in that list: there, pass; not there, don't pass
// GROUP 8 — category/element prefix is optional
// GROUP 9 — real name can't be changed; pass if found, block if not
// GROUP 10 — if the matched entry is still in the Learning category (not fully mastered
//           yet), block it even though the name matched — not usable until it graduates
// GROUP 11 — helping verbs (have/has/had, do/does/did/done, will/would/could/should/shall)
//           and their negatives (haven't, don't, won't, shan't, etc.) are never a live claim —
//           let all of these pass
// GROUP 12 — desire/aspiration verbs: wanting, wishing, or hoping to use an ability is not
//           the same as using it. Covers desire, want, hope, crave, seek, dream, and wish,
//           each in its five conjugated forms (base, 3rd-person -s, -ing, past, past
//           participle — "sought" for seek, "dreamt/dreamed" for dream), affirmative or
//           negated (not/never/don't/doesn't/didn't + the verb). "dream" no longer requires a
//           trailing "of" — "I dream of using Sharingan" and "I keep dreaming about my Fire
//           Dragon Technique" both pass here now. Same pass-through treatment
//           as Group 11, split out as its own group since it's a distinct vocabulary
//           (aspiration, not ability/helping verbs). E.g. "I wish to use Fire Dragon Jutsu",
//           "I hope not of using Sharingan", "I want to use Teleportation Power" all pass here.
// GROUP 13 — preference/selection verbs: preferring or choosing one ability OVER another is
//           not the same as using either one. Covers prefer, favor, choose, select, like
//           better, rather (have/has/had, or bare), pick, go for, opt for, prioritize, value,
//           and appreciate, each in its conjugated forms (base, 3rd-person -s, -ing, past,
//           past participle — "chose/chosen" for choose, "went/gone" for go), affirmative or
//           negated (not/never/don't/doesn't/didn't + the verb). "rather" is no longer locked
//           to "have" alone — since this check scans the whole clause before the matched claim
//           verb, a bare "rather" now catches it regardless of which verb follows: "I'd rather
//           use", "she'd rather choose", "he'd rather pick" all pass here now, on top of the
//           original "I'd rather have used". Same pass-through treatment as
//           Groups 11/12, split into its own group since it's a distinct vocabulary
//           (preference/comparison, not aspiration or helping verbs). "desire" stays only in
//           Group 12, not duplicated here. E.g. "I choose Rinnegan over Sharingan",
//           "I value Fire Jutsu over Water Dragon Jutsu", "I will not go for Ash Bombing
//           Technique", "I picked up a sword and pick Fire Dragon Technique over Sharingan"
//           all pass here.
// GROUP 14 — stopping/discontinuation verbs: stopping, quitting, or giving up on an ability is
//           not a live claim of using it right now. Covers stop, quit, cease, abandon, give up
//           (on), drop, discontinue, and halt, each in its conjugated forms (base, 3rd-person
//           -s, -ing, past, past participle — "gave up"/"given up" for give up), affirmative
//           or negated (not/never/don't/doesn't/didn't + the verb). Same pass-through
//           treatment as Groups 11/12/13, split into its own group since it's a distinct
//           vocabulary (discontinuation, not aspiration/preference/helping verbs). E.g. "I
//           stop using Fire Dragon Technique", "I quit training in Sharingan", "I gave up on
//           Rinnegan" all pass here.
// ################################################################################

// GROUP 2
const CLAIM_VERB_SRC = 'use[sd]?|using|cast[s]?|casting|activat(?:e[sd]?|ing)|channel(?:s|ed|ling|ing)?|summon[s]?|summoned|summoning|perform[s]?|performed|performing|releas(?:e[sd]?|ing)|launch(?:es|ed)?|launching|unlock(?:s|ed)?|unlocking';
// GROUP 3 — fusion verb list, all forms. Only these 5 base verbs, nothing else:
// merge, unite, combine, fuse, blend. Combined into the same verbRe as Group 2's
// CLAIM_VERB_SRC (that combined match/pass check is Group 4 — see prechecker below), so a
// fusion verb is just another trigger into the identical Group 5-11 pipeline — no separate
// fusion codepath.
const CLAIM_FUSION_VERB_SRC = 'merg(?:e[sd]?|ing)|unit(?:e[sd]?|ing)|combin(?:e[sd]?|ing)|fus(?:e[sd]?|ing)|blend(?:s|ed|ing)?';
// GROUP 11 — the skip list: anything here sitting right before a verb means "not a
// live claim, let it pass". Line 1 is negation/hypothetical/attempt (desire/aspiration verbs
// — want, wish, hope, etc. — moved out to their own Group 12 below); line 2 is
// every helping/auxiliary verb, affirmative AND negative — have/has/had, do/does/did/done,
// will/would/could/should/shall — plus their negatives (haven't, hasn't, hadn't, don't,
// doesn't, didn't, won't, wouldn't, couldn't, shouldn't, shan't) and contractions (I'll, I'd).
const CLAIM_SKIP_BEFORE_SRC = "\\b(?:not|never|no|without|try|tries|trying|tried|attempt|attempts|attempting|attempted|plan|plans|planning|planned|about\\s+to|going\\s+to|gonna|if|imagine|imagining|consider|considering|pretend|pretending|think|thinks|thinking|thought)\\b" +
  "|\\b(?:will|would|could|might|may|should|shall|have|has|had|do|does|did|done)\\b" +
  "|\\b(?:won'?t|wont|can'?t|cant|cannot|couldn'?t|wouldn'?t|shouldn'?t|shan'?t|shant|didn'?t|doesn'?t|don'?t|haven'?t|hasn'?t|hadn'?t)\\b" +
  "|\\b[a-z]+'(?:ll|d|ve)\\b";
// GROUP 12 — desire/aspiration verb list, all forms: desire, want, hope, crave, seek,
// dream, wish. Each covered across its five conjugated forms (base, 3rd-person -s,
// -ing, past, past participle — "sought" is seek's irregular past/past-participle;
// "dreamt"/"dreamed" both accepted for dream). "dream" no longer requires a trailing "of" —
// this function only ever runs on the player's own message (see Group 1), never
// narrator/story text, so there's no literal in-story dream sequence to guard against; a bare
// "I dream about using Sharingan" now passes here just like "I dream of using Sharingan" did.
const CLAIM_DESIRE_VERB_SRC = 'desir(?:e[sd]?|ing)|want(?:s|ed|ing)?|hop(?:e[sd]?|ing)|crav(?:e[sd]?|ing)|seek(?:s|ing)?|sought|dream(?:s|ing|ed|t)?|wish(?:e[sd]|ing)?';
// GROUP 12 (cont.) — negated forms of the same verbs (not/never/don't/doesn't/didn't + verb).
// Technically redundant with Group 11's general negation words above (a bare "don't" or
// "didn't" anywhere in the window already triggers a skip on its own), but spelled out
// explicitly here so this group's own vocabulary list is complete and self-contained.
const CLAIM_DESIRE_SKIP_SRC = `\\b(?:${CLAIM_DESIRE_VERB_SRC})\\b|\\b(?:not|never|don'?t|doesn'?t|didn'?t)\\s+(?:${CLAIM_DESIRE_VERB_SRC})\\b`;
// GROUP 13 — preference/selection verb list, all forms: prefer, favor(ur), choose, select,
// like better, rather (have/has/had, or bare — see note below), pick, go for, opt for,
// prioritize, value, appreciate. Each covered across its conjugated forms (base, 3rd-person
// -s, -ing, past, past participle — "chose"/"chosen" for choose's irregular
// past/past-participle, "went"/"gone" for go). "like better" and "rather" are checked as
// adjacent-ish phrases (a small word gap tolerated for "like X better") rather than single
// tokens, since they're multi-word expressions. NOTE on "rather": this whole check (see
// prechecker below) scans the ENTIRE clause before the matched claim verb, not just the word
// directly touching it, so a bare "rather" — with no "have/has/had" needed — is already enough
// to catch it regardless of which verb follows: "I'd rather use Fire Dragon Technique", "she'd
// rather choose Fire Dragon Technique", "he'd rather pick Rinnegan", and the original "I'd
// rather have used Fire Dragon Technique" all match now, not just the old "have"-only form.
// A standalone "opt for" (no "rather" needed) is also added as its own preference verb.
// "desire" stays exclusively in Group 12 (not duplicated here) even though it's also
// preference-flavored.
const CLAIM_PREFERENCE_VERB_SRC = 'prefer(?:s|ring|red)?|favou?r(?:s|ing|ed)?|choos(?:e[s]?|ing)|chose|chosen|select(?:s|ing|ed)?|lik(?:e[sd]?|ing)(?:\\s+\\S+){0,3}\\s+better|rather(?:\\s+hav(?:e|ing)?|\\s+has|\\s+had)?|pick(?:s|ing|ed)?|(?:go(?:es|ing)?|went|gone)\\s+for|opt(?:s|ing|ed)?\\s+for|priorit(?:ize|ise)(?:s|d|ing)?|valu(?:e[sd]?|ing)|appreciat(?:e[sd]?|ing)';
// GROUP 13 (cont.) — negated forms of the same verbs (not/never/don't/doesn't/didn't + verb).
// Same redundancy note as Group 12: a bare negation word already triggers a skip via Group
// 11 on its own, but spelled out here so this group's vocabulary list is self-contained.
const CLAIM_PREFERENCE_SKIP_SRC = `\\b(?:${CLAIM_PREFERENCE_VERB_SRC})\\b|\\b(?:not|never|don'?t|doesn'?t|didn'?t)\\s+(?:${CLAIM_PREFERENCE_VERB_SRC})\\b`;
// GROUP 14 — stopping/discontinuation verb list, all forms: stop, quit, cease, abandon, give
// up (on), drop, discontinue, halt. Each covered across its conjugated forms (base,
// 3rd-person -s, -ing, past, past participle — "gave up"/"given up" for give up, which also
// optionally takes a trailing "on"). Stopping, quitting, or giving up on an ability is not a
// live claim of using it right now, so this gets the same pass-through treatment as Groups
// 11/12/13, split into its own group since it's a distinct vocabulary (discontinuation, not
// aspiration/preference/helping verbs).
const CLAIM_STOP_VERB_SRC = 'stop(?:s|ping|ped)?|quit(?:s|ting)?|ceas(?:e[sd]?|ing)|abandon(?:s|ing|ed)?|giv(?:e[s]?|ing)\\s+up(?:\\s+on)?|gave\\s+up(?:\\s+on)?|given\\s+up(?:\\s+on)?|drop(?:s|ping|ped)?|discontinu(?:e[sd]?|ing)|halt(?:s|ing|ed)?';
// GROUP 14 (cont.) — negated forms of the same verbs (not/never/don't/doesn't/didn't + verb).
// Same redundancy note as Groups 12/13: a bare negation word already triggers a skip via
// Group 11 on its own, but spelled out here so this group's vocabulary list is
// self-contained.
const CLAIM_STOP_SKIP_SRC = `\\b(?:${CLAIM_STOP_VERB_SRC})\\b|\\b(?:not|never|don'?t|doesn'?t|didn'?t)\\s+(?:${CLAIM_STOP_VERB_SRC})\\b`;
// GROUP 5 / GROUP 6 / GROUP 7 — shared word-normalizing utility: used to build the extracted
// claim phrase's words (Group 5's tail end) as well as each sheet entry's words (Group 6),
// so the two sides compare on equal footing when Group 7 does the lookup.
const CLAIM_STRIP_WORDS = new Set([
  'jutsu','technique','techniques','skill','skills','ability','abilities','power','powers',
  'spell','spells','move','moves','attack','attacks','style','styles',
  'enchantment','enchantments','incantation','incantations','hex','hexes','curse','curses',
  'blessing','blessings','rite','rites','ritual','rituals','chant','chants',
  'program','programs','protocol','protocols','routine','routines','subroutine','subroutines',
  'algorithm','algorithms','module','modules','upgrade','upgrades','mod','mods','hack','hacks',
  'exploit','exploits','script','scripts',
  'gift','gifts','mutation','mutations','combo','combos','maneuver','maneuvers','manoeuvre','manoeuvres',
  'form','forms','stance','stances','perk','perks','feat','feats','trait','traits','talent','talents',
  'buff','buffs','trick','tricks','method','methods',
  'the','and','with','then','now','again','today','tomorrow','you','your','yours','i',"i'm",'im',
  'he','she','they','we','it','this','that','these','those','my','his','her','their','its','some','a','an'
]);
function claimPhraseWords(phrase){
  return phrase.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !CLAIM_STRIP_WORDS.has(w));
}
// GROUP 9
function sameWordRoot(a, b){
  if(a === b) return true;
  const minLen = Math.min(a.length, b.length);
  if(minLen < 5) return false;
  const prefixLen = Math.min(6, minLen - 1);
  return a.slice(0, prefixLen) === b.slice(0, prefixLen);
}

// GROUP 6 — this panel is always the CURRENT world's panel (passed in by the caller, which
// looks it up via getPanel(world.id)) — never another world's sheet. Pulls from BOTH the
// Skills & Abilities category (fully mastered, where:'skills') and the Learning category
// (still in progress, where:'learning') — see GROUP 10 below for why 'learning' still matters.
function panelEntryWordSets(panel){
  const sets = [];
  if(!panel || !panel.categories) return sets;
  const skillsKey = findExistingKey(panel.categories, 'Skills & Abilities');
  const skillsCat = skillsKey ? panel.categories[skillsKey] : null;
  if(skillsCat && skillsCat.type === 'list' && Array.isArray(skillsCat.data)){
    skillsCat.data.forEach(it => {
      const ws = claimPhraseWords(String(it));
      if(ws.length) sets.push({ words: ws, where: 'skills' });
    });
  }
  const learningKey = findExistingKey(panel.categories, 'Learning');
  const learningCat = learningKey ? panel.categories[learningKey] : null;
  if(learningCat && learningCat.type === 'kv' && learningCat.data){
    Object.keys(learningCat.data).forEach(k => {
      const ws = claimPhraseWords(String(k));
      if(ws.length) sets.push({ words: ws, where: 'learning' });
    });
  }
  return sets;
}
// GROUP 8
function sequenceMatches(claimWords, chunk){
  if(claimWords.length !== chunk.length) return false;
  return claimWords.every((w,i) => w === chunk[i] || sameWordRoot(w, chunk[i]));
}
// GROUP 8
function phraseMatchesEntry(claimWords, entryWords){
  if(!claimWords.length || claimWords.length > entryWords.length) return false;
  if(claimWords.length === entryWords.length) return sequenceMatches(claimWords, entryWords);
  const prefix = entryWords.slice(0, claimWords.length);
  const suffix = entryWords.slice(entryWords.length - claimWords.length);
  return sequenceMatches(claimWords, prefix) || sequenceMatches(claimWords, suffix);
}
// GROUP 7 / GROUP 9
function abilityWordsMatch(words, entryWordLists){
  if(!words.length) return null;
  return entryWordLists.find(entry => phraseMatchesEntry(words, entry.words)) || null;
}

function prechecker(userText, panel){
  if(!panel || !panel.categories) return null;
  // GROUP 6
  const entryWordSets = panelEntryWordSets(panel);
  if(!entryWordSets.length) return null;

  // GROUP 2 / GROUP 3 — fusion verbs feed the same verbRe as the core claim verbs, so a
  // fusion verb ("I merge my Fireball and Ice Lance") runs through the identical
  // downstream pipeline below (Groups 5-11) as any other claim verb — no separate fusion branch.
  // GROUP 4 — verb match or pass: if the combined verb regex matches (Group 2's core list or
  // Group 3's fusion list), the loop below proceeds to the next step (Group 5's name-attached
  // check) for that match; if it doesn't match anywhere in userText, verbRe.exec returns null,
  // the while loop never runs, and the whole check is skipped entirely — prechecker just
  // returns null.
  const verbRe = new RegExp(`\\b(?:${CLAIM_VERB_SRC}|${CLAIM_FUSION_VERB_SRC})\\b`, 'gi');
  // GROUP 11
  const skipRe = new RegExp(CLAIM_SKIP_BEFORE_SRC, 'i');
  // GROUP 12
  const desireRe = new RegExp(CLAIM_DESIRE_SKIP_SRC, 'i');
  // GROUP 13
  const preferenceRe = new RegExp(CLAIM_PREFERENCE_SKIP_SRC, 'i');
  // GROUP 14
  const stopRe = new RegExp(CLAIM_STOP_SKIP_SRC, 'i');
  // GROUP 5 — the shape a NAME has to have right after the verb to count as "attached" at
  // all: an optional leading my/a/an/the/some/his/her/their/its, up to 5 throwaway lowercase
  // words, then 1-5 capitalized words. This is the attached-or-not test itself, not the
  // sheet lookup (that's Group 7) — a capitalized phrase can match here and still turn out
  // not to be a real entry, and that's fine, it still counts as "attached" and proceeds.
  const SEP = '[\\s,;:\\u2013\\u2014-]+';
  const phraseRe = new RegExp(`^${SEP}(?:(?:my|a|an|the|some|his|her|their|its)${SEP})?(?:[a-z]+${SEP}){0,5}?((?:[A-Z][a-zA-Z'\u2019-]*\\s*){1,5})`);

  // GROUP 1 — userText is always the player's own message; the story/narrator's own text is
  // never passed into this function at all
  let vm;
  while((vm = verbRe.exec(userText))){
    const verbEnd = vm.index + vm[0].length;
    const searchStart = Math.max(0, vm.index - 100);
    const priorText = userText.slice(searchStart, vm.index);
    const lastTerm = Math.max(priorText.lastIndexOf('.'), priorText.lastIndexOf('!'), priorText.lastIndexOf('?'), priorText.lastIndexOf('\n'));
    const before = lastTerm !== -1 ? priorText.slice(lastTerm + 1) : priorText;
    // GROUP 11 — not a live claim (negated, hypothetical, or wrapped in a helping verb), pass
    if(skipRe.test(before)) continue;
    // GROUP 12 — not a live claim (desire/aspiration verb — wanting, wishing, hoping, etc.,
    // affirmative or negated), pass
    if(desireRe.test(before)) continue;
    // GROUP 13 — not a live claim (preference/selection verb — preferring, choosing, valuing
    // one ability over another, etc., affirmative or negated), pass
    if(preferenceRe.test(before)) continue;
    // GROUP 14 — not a live claim (stopping/discontinuation verb — stopping, quitting, giving
    // up on an ability, etc., affirmative or negated), pass
    if(stopRe.test(before)) continue;
    const afterFull = userText.slice(verbEnd);
    const termIdx = afterFull.search(/[.!?\n]/);
    if(termIdx !== -1 && afterFull[termIdx] === '?') continue;
    // GROUP 5 — does a skill/ability/Learning-shaped NAME attach to this verb at all?
    // This does NOT check the sheet yet (that's Group 7) — it only asks "is there something
    // name-shaped here for the verb to be claiming". No match at all → nothing is attached,
    // so this claim passes right here without touching any group below.
    const pm = phraseRe.exec(afterFull);
    if(!pm) continue;
    // GROUP 5 (cont.) — a capitalized chunk showed up, but confirm it isn't just riding on a
    // stray preposition/filler ("using it to Cast a spell") or missing a valid lead-in — if
    // so, treat it the same as no name attached and pass without going further.
    const prefix = pm[0].slice(0, pm[0].length - pm[1].length);
    const prefixWords = prefix.toLowerCase().match(/[a-z]+/g) || [];
    const hasPossessive = /\b(?:my|his|her|their|its)\b/.test(prefix);
    const isBare = prefixWords.length === 0;
    const leadsWithArticle = prefixWords.length > 0 && /^(?:a|an|the|some)$/.test(prefixWords[0]);
    const RISKY_FILLER = /^(?:at|to|toward|towards|about|from|of|on|in|into|onto|upon|near|beside|behind|under|over|with|through|across|along|among|between|during|until|before|after|off|within|per|via|versus|vs|for|showing|featuring|depicting|mentioning|describing|involving|regarding|concerning|named|called)$/;
    const hasRiskyFiller = prefixWords.some(w => RISKY_FILLER.test(w));
    if(hasRiskyFiller || (!hasPossessive && !isBare && !leadsWithArticle)) continue;
    const phrase = pm[1].trim().replace(/\s+/g, ' ');
    const words = claimPhraseWords(phrase);
    if(!words.length) continue;
    // GROUP 5 done — a real name-shaped phrase is attached to the verb (whether or not it
    // turns out to be a genuine entry is irrelevant here); proceed to Group 6/7 below.

    // GROUP 7 / GROUP 8 / GROUP 9 — look up against the sheet; pass if found, block if not
    const known = abilityWordsMatch(words, entryWordSets);
    if(!known) return `You don't have this type of power.`;
    // GROUP 10 — matched, but it's still in Learning (not fully mastered yet) — block it too
    if(known.where === 'learning') return `"${phrase}" is still in Learning — not usable yet.`;
  }
  return null;
}


// ################################################################################
// SECTION 7 — INFO MODAL ENTRIES: SKILLS & ABILITIES / LEARNING
// The two CAT_INFO entries for these sections, moved out of script_letter_of_records.js'
// CAT_INFO array so this pair's "what is this section?" text sits alongside the rest of
// its guard/migration/claim-check logic instead of in the generic rendering file.
// getCatInfo (still in script_letter_of_records.js, since it also serves every other
// category) checks this array right after its own CAT_INFO — same matching approach
// (a regex `test` against the trimmed category name), so the lookup itself didn't change,
// only where these two entries' text lives.
// ################################################################################
const CAT_INFO_SAAL = [
  { test:/^skills?(\s|&|$)/i, title:'Skills & Abilities',
    what:'DEFINITION: The complete, permanent record of every jutsu, technique, spell, or power the character can actually use right now \u2014 anything the character\u2019s own body or mind can do. This is what the AI checks before letting the character use an ability.\n\nNOT INCLUDED HERE: A physical object with a magical effect (a magic sword, an enchanted ring, a scroll, a potion) is never listed here, no matter how powerful \u2014 it stays in Inventory instead, since the power belongs to the object, not the character.\n\nTAGS:\n\u2022 "(Innate Power)" / "(Affinity)" \u2014 a bloodline gift or natural aptitude set once at world creation. The story can never add, retag, or remove one of these mid-play, even for something narrated as awakening or being discovered later; anything gained during play always logs as a normal, untagged entry instead.\n\u2022 "(Fusion)" \u2014 arrived here the normal way, by graduating out of Learning past 90%, after being created by fusing two already-owned entries together (see Learning for how fusion itself works).\n\nEvery entry here also carries a permanent lowercase-roman code \u2014 (i), (ii), (iii), and so on \u2014 shown right next to it (see REFERENCE CODES below).',
    how:'ADDED: An entry is added the moment the story shows the character fully acquiring an ability \u2014 buying or being taught something complete in one scene, or a "Learning" entry passing 90% and graduating in on its own (including a fused entry, once it graduates). "(Innate Power)"/"(Affinity)" entries only ever come from world creation, never mid-story.\n\nREMOVED: Tap the \u2715 on an entry\u2019s chip to permanently remove it from the sheet. Deleting an entry never frees its reference code back up \u2014 that code retires along with it and is never reused.\n\nMERGED (Fusion): Entries here aren\u2019t merged directly \u2014 fusing happens over in Learning, by naming two owned Skills & Abilities entries together with a clear intent to combine them. Once that fused Learning entry graduates past 90%, it lands here as a normal entry tagged "(Fusion)" \u2014 both original source entries stay fully intact and untouched the whole time.',
    wont:'BLOCKED (nothing happens):\n\u2022 Just talking about wanting a power, or attempting one that isn\u2019t listed yet.\n\u2022 A skill book, scroll, or other item merely being bought or owned \u2014 that item sits in Inventory until the story actually shows the character starting to learn from it.\n\u2022 A brand-new "(Innate Power)" or "(Affinity)" entry appearing mid-story \u2014 those are world-creation only, never legitimate mid-play.\n\nSomething has to be shown as genuinely, fully gained before it appears here \u2014 the story treats this list as the hard limit on what the character can do.',
    use:'REFERENCE CODES: The "(i)", "(ii)", "(iii)"... next to each entry is a permanent reference code, handed out in the order entries are created. It\u2019s shared with Learning \u2014 both sections draw from the same running sequence, so no two entries between them ever carry the same code. A code is permanent once assigned: it\u2019s never reused or reassigned, even if the entry is later deleted, and a Learning entry keeps the exact same code when it graduates into Skills & Abilities \u2014 graduating is a state change, not a new entry. It\u2019s an identifying label only \u2014 the story always needs the entry\u2019s actual full name to use, train, or fuse it; a bare code on its own doesn\u2019t work.' },
  { test:/^learning$/i, title:'Learning',
    what:'DEFINITION: Skills or techniques the character has started training in but hasn\u2019t fully mastered yet, tracked as a percentage toward 100%. This section only appears once training actually begins \u2014 it isn\u2019t there from the start.\n\nFUSION ENTRIES: An entry named "... (Fusion)" is the result of fusing two already-owned Skills & Abilities entries together \u2014 both sources stay fully intact, and the fused entry trains at half speed (+5% instead of +10% per confirmed session).\n\nEvery entry here also carries a permanent lowercase-roman code \u2014 (i), (ii), (iii), and so on \u2014 shown right next to it (see REFERENCE CODES below).',
    how:'ADDED: An entry appears the first time the story shows real practice beginning \u2014 including starting to study from a bought/found skill book or scroll, which itself stays put in Inventory until then.\n\nPROGRESS: Percentage only rises by a flat +10% per confirmed practice/study message (+5% for a fused entry) \u2014 and only when the story shows actual study, drilling, or training actually happening.\n\nMERGED (Fusion): A fused entry is created by naming, in full, two owned Skills & Abilities entries together with a clear intent to fuse/combine them. Both source entries stay fully intact over in Skills & Abilities \u2014 fusing never consumes or removes them.\n\nGRADUATION (removed from here): Once an entry passes 90% (91% or higher \u2014 landing exactly on 90% isn\u2019t quite enough), it moves itself out of Learning and into Skills & Abilities as a fully usable entry, keeping its identical reference code the whole way.',
    wont:'BLOCKED (nothing happens):\n\u2022 Simply wanting to learn something.\n\u2022 Using a skill without training it.\n\nNeither one moves the percentage \u2014 only shown practice/study does.',
    use:'REFERENCE CODES: The "(i)", "(ii)", "(iii)"... next to each entry is a permanent reference code, handed out in the order entries are created, from the SAME running sequence Skills & Abilities uses \u2014 the two sections never share a code between different entries. A code is permanent once assigned: never reused or reassigned, even after the entry graduates into Skills & Abilities (it keeps the identical code \u2014 graduating is a state change, not a new entry) or is otherwise deleted. It\u2019s an identifying label only \u2014 the story always needs the entry\u2019s actual full name to train it or fuse it; a bare code on its own doesn\u2019t work.' },
];


// ================= RELATIONSHIPS — SHORT-LABEL DISPLAY HELPER — MOVED =================
// relationshipShortLabel now lives in script_chatroom.js, right next to renderPanelHtml
// which calls it. Same as before the move — global scope, so file load order between the
// two doesn't matter.
