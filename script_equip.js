/* script_equip.js — Equip Box: the visual equip compass (display-only summary of
   Inventory's on-body statuses) and its tap-to-upload picker wiring.

   This used to be Section 3 of a combined script_inventory_equip.js, split out
   into its own file so the rendering layer sits apart from Inventory's data
   guards. Reads Inventory's own entries/statuses; writes nothing back to the
   sheet. Depends on globals from index.html's inline Section 1 and from
   script_inventory.js (splitItemEntry, escapeHtml) — load script_inventory.js
   first (or anything that defines those globals); load order relative to
   script_chatroom.js, script_finance.js, script_tase.js, and script_saal.js
   doesn't matter — all share one global scope.

   script_chatroom.js calls renderEquipCompassHtml, defined here, from its own
   Inventory-"expand"-button click handler. (setEquipHubPhoto, for the now-removed
   tap-to-upload hub images, is dead code left in script_inventory.js — nothing
   in either file calls it anymore.)

   Order is for readability only — every top-level binding is a function
   declaration or a plain const assigned at load time, so nothing above is
   order-sensitive at runtime.
   ################################################################################ */

// ################################################################################
// SECTION 3 — EQUIP BOX
// Display-only visual summary of Inventory's on-body ('Equipped') statuses — the
// person-shaped slot grid — plus the tap-to-upload handlers for its two frozen hub
// images. Reads Inventory's own entries/statuses; writes nothing back to the sheet.
// ################################################################################


// ---------- Equip compass: display-only visual summary of Inventory's on-body statuses ----------
// Reads the same Inventory entries/statuses everything above already maintains — no new
// data, no new guard. An item counts as "on body" when its status (from splitItemEntry)
// is one of these; slot is guessed from keywords in the item's name. Purely a render-time
// grouping for the Letter of Records — never written back to the sheet.
// For now the only statuses this equip system itself writes or recognizes are "Equipped" and
// nothing (unequipped) — the long-press action sheet's toggle only ever sets one of those two.
// Worn/Sheathed/Held are no longer treated as on-body here (an item can still carry any other
// status text the story writes, e.g. "Poisoned" or "Hidden under the bed" — that's a separate,
// unrelated system — it just won't show as equipped in the box/slots below unless it's
// literally "Equipped").
const EQUIP_ON_BODY_STATUSES = ['equipped'];
function isOnBodyStatus(status){
  if(status == null) return false;
  return EQUIP_ON_BODY_STATUSES.includes(String(status).toLowerCase());
}
const EQUIP_SLOT_RULES = [
  // --- head-to-foot order: full body, head/hair/face, neck, shoulders, chest, back, arms,
  // wrist, hands, waist, thigh, foot. 26 slots total (23 previous + hair, left shoulder,
  // right shoulder). Each rule also carries a `group` — purely for organizing the legend
  // into labeled, well-spaced sections; it has no effect on matching/merging. ---
  { slot:'full-body', icon:'🥋', label:'Full body', group:'Body', kws:['bodysuit','jumpsuit','onesie','full-body','full body'] },
  { slot:'head', icon:'🪖', label:'Head / forehead', group:'Head & Face', kws:['helmet','helm','bascinet','barbute','sallet','kabuto','armet','morion','crown','coronet','circlet','diadem','tiara','halo','hat','fedora','derby','sombrero','cap','beanie','turban','dastar','pagri','hood','balaclava','forehead guard','forehead plate','headpiece','forehead'] },
  // NOTE ON ORDER: 'face' is checked BEFORE 'hair' below (deliberately out of pure
  // head-to-foot order) so that "wig beard" / "wig moustache" — matched explicitly by face's
  // keyword list — get first crack, since they'd otherwise be swallowed by the bare 'wig'
  // keyword in hair's catch-all.
  // Face split into three regions (full face, eyes, below-eyes) instead of one catch-all —
  // lets an eye item (goggles) and a lower-face item (mouth guard) show as separately equipped
  // instead of overwriting each other in a single 'face' slot. 'ears' is a new slot too, split
  // out of the old unmatched-accessory bucket. All four checked BEFORE 'hair' below so
  // "wig beard" / "wig moustache" get claimed by face-lower before hair's bare 'wig' can grab
  // them.
  { slot:'face-full', icon:'🎭', label:'Full face', group:'Head & Face', kws:['mask','veil','face shield','face cage','face armor','face covering','face cover'] },
  { slot:'eyes', icon:'🥽', label:'Eyes', group:'Head & Face', kws:['goggles','glasses','monocle','blindfold','visor','eye patch','eye shield','eye cover'] },
  { slot:'face-lower', icon:'😷', label:'Lower face', group:'Head & Face', kws:['nose guard','mouth guard','mouthpiece','chin guard','jaw guard','fake beard','false beard','wig beard','wig moustache','fake moustache','false moustache'] },
  { slot:'ears', icon:'💎', label:'Ears', group:'Head & Face', kws:['earring','ear cuff','ear chain','ear petal'] },
  // Broad 'hair' catch-all — any item whose name contains "hair" anywhere (hair clip, hair
  // tie, fake hair, hair ornament, etc.) routes here without needing every phrasing spelled
  // out. Named accessory kws still listed for items that don't literally say "hair" (headband,
  // barrette, scrunchie) or use non-English/compound terms.
  { slot:'hair', icon:'🎀', label:'Hair', group:'Head & Face', kws:['hair','wig','headband','hairband','hair band','hair tie','hair bow','barrette','scrunchie','hair comb','hair stick','hair claw','hair pin'] },
  { slot:'neck', icon:'📿', label:'Neck', group:'Neck & Shoulders', kws:['amulet','necklace','pendant','torc','choker','medallion','neckpiece','locket','neck chain'] },
  // shoulder-left/-right: unlike the other left/right pairs below, shoulder items DO get
  // auto-guessed now — see SHOULDER_KWS + the special-case handling in computeEquipSlots.
  // Their own kws stay empty here on purpose (matching happens before the generic per-rule
  // loop reaches them, and before it could otherwise mis-route e.g. "Shoulder Armor" to Chest
  // via the bare 'armor' keyword there).
  { slot:'shoulder-left', icon:'🔰', label:'Left shoulder', group:'Neck & Shoulders', kws:[] },
  { slot:'shoulder-right', icon:'🔰', label:'Right shoulder', group:'Neck & Shoulders', kws:[] },
  { slot:'chest', icon:'🛡️', label:'Chest', group:'Torso', kws:['armor','cuirass','robe','coat','jacket','vest','kimono','plate','breastplate'] },
  { slot:'back', icon:'🎒', label:'Back', group:'Torso', kws:['cloak','cape','mantle','backpack','quiver','satchel'] },

  // --- positional/manual: left vs right, inner vs outer wrist, worn vs held in hand — can't
  // be told apart from an item's name alone, so these never auto-fill yet. Placeholder icon
  // only; will stay "Empty" until we decide how an item gets pinned to one of these.
  // Labels below use the plain standard term where one exists (Upper Arm, Forearm, Thigh —
  // no side-vs-side ambiguity to resolve), and fall back to an em-dash qualifier — matching
  // the item-status style used elsewhere on the sheet (e.g. "Kunai — Sheathed") — only where
  // there's no single clean word for the distinction (wrist position, hand worn vs. held).
  // Every paired slot uses the SAME qualifier vocabulary on both sides (e.g. inner/outer for
  // both wrists, not inner/outer on one side and front/back on the other) so a left/right pair
  // always reads as the obviously-same spot on opposite limbs. Same slot keys/kws/icons as
  // before; only the display text changed. ---
  { slot:'upper-arm-left', icon:'💪', label:'Left upper arm', group:'Arms', kws:[] },
  { slot:'upper-arm-right', icon:'💪', label:'Right upper arm', group:'Arms', kws:[] },
  { slot:'forearm-left', icon:'🦾', label:'Left forearm', group:'Arms', kws:[] },
  { slot:'forearm-right', icon:'🦾', label:'Right forearm', group:'Arms', kws:[] },
  { slot:'wrist-upper-left', icon:'⌚', label:'Left wrist — front', group:'Wrists', kws:[] },
  { slot:'wrist-lower-left', icon:'🔗', label:'Left wrist — back', group:'Wrists', kws:[] },
  { slot:'wrist-front-right', icon:'⌚', label:'Right wrist — front', group:'Wrists', kws:[] },
  { slot:'wrist-back-right', icon:'🔗', label:'Right wrist — back', group:'Wrists', kws:[] },
  { slot:'hand-left-wearing', icon:'💍', label:'Left hand — worn', group:'Hands', kws:[] },
  { slot:'hand-left-action', icon:'🗡️', label:'Left hand — held', group:'Hands', kws:[] },
  { slot:'hand-right-wearing', icon:'💍', label:'Right hand — worn', group:'Hands', kws:[] },
  { slot:'hand-right-action', icon:'🗡️', label:'Right hand — held', group:'Hands', kws:[] },

  // --- auto-guessed, resumed here to keep the whole array in head-to-foot order ---
  { slot:'waist', icon:'🪢', label:'Waist', group:'Waist', kws:['belt','sash','girdle','waistband'] },
  { slot:'legs', icon:'👖', label:'Legs', group:'Legs', kws:['greaves','trousers','pants','leggings','hakama'] },
  { slot:'thigh-left', icon:'🦵', label:'Left thigh', group:'Thighs', kws:[] },
  { slot:'thigh-right', icon:'🦵', label:'Right thigh', group:'Thighs', kws:[] },
  { slot:'foot', icon:'👢', label:'Feet / ankles', group:'Feet', kws:['boot','tabi','shoe','sandal','geta','anklet'] },
];
// Shoulder items (pauldrons, epaulettes, etc.) are checked separately from the generic
// per-rule loop in computeEquipSlots below, for two reasons: (1) there's no way to tell left
// vs right from an item's name, so matching here just means "this is A shoulder item" and the
// left/right split happens by equip order instead of by keyword; (2) checking it first also
// keeps something like "Shoulder Armor" from being grabbed by Chest's bare 'armor' keyword
// before it ever gets a chance to be recognized as a shoulder piece.
const SHOULDER_KWS = ['pauldron','spaulder','shoulder guard','shoulder pad','shoulder plate','shoulder piece','shoulder protector','shoulder collar','shoulder board','aiguillette','shoulder insignia','shoulder patch','shoulder flash','epaulet','epaulette','shoulder cape','shoulder harness','shoulder holster','shoulder'];
function isShoulderItem(name){
  const n = String(name||'').toLowerCase();
  return SHOULDER_KWS.some(k => n.includes(k));
}
function guessEquipSlot(name){
  const n = String(name||'').toLowerCase();
  for(const r of EQUIP_SLOT_RULES){ if(r.kws.some(k => n.includes(k))) return r; }
  return { slot:'accessory', icon:'🏷️', label:'Accessory' };
}
// Builds { bySlot, accessories } straight from Inventory's own list entries — reuses
// splitItemEntry so an en dash vs em dash status suffix, quantities, etc. are read
// identically to every other Inventory-facing view. `ids` (same index as `items`, i.e.
// Inventory's own cat.ids) is threaded through so each matched item keeps its permanent
// hidden ID — needed to look up its stored photo for the filled-slot display below.
// A full-face covering physically rules out separately equipping something in Lower face or
// Ears underneath it (you can't also have a mouth guard or earrings on while a full face
// mask/shield/cage is on) — DISABLED_BY maps a slot to the list of slots it blocks. Display-only,
// same as the rest of this compass: it doesn't stop the Inventory long-press sheet from setting
// an item's status to "Equipped", it just stops that item from being shown as filled here while
// the blocking slot is occupied.
const EQUIP_SLOT_DISABLED_BY = { 'face-full': ['eyes', 'face-lower', 'ears'] };
function computeEquipSlots(items, ids){
  const bySlot = {};
  const accessories = [];
  (items||[]).forEach((raw, i)=>{
    const it = splitItemEntry(raw);
    if(!isOnBodyStatus(it.status)) return;
    const id = (ids && ids[i]) || null;
    // Shoulder items fill Left first, then Right, purely by the order they're encountered
    // here (i.e. Inventory's own list order) — same idea as buying/equipping one at a time in
    // a game: whichever one you equipped first lands in Left, the next one in Right. A third
    // simultaneously-equipped shoulder item (both slots already taken) falls back to Accessory
    // rather than being dropped silently.
    if(isShoulderItem(it.name)){
      const openSlot = !bySlot['shoulder-left'] ? 'shoulder-left' : (!bySlot['shoulder-right'] ? 'shoulder-right' : null);
      if(openSlot){
        const rule = EQUIP_SLOT_RULES.find(r => r.slot === openSlot);
        bySlot[openSlot] = Object.assign({}, it, rule, { id });
      } else {
        accessories.push(Object.assign({}, it, { slot:'accessory', icon:'🏷️', label:'Accessory' }, { id }));
      }
      return;
    }
    const rule = guessEquipSlot(it.name);
    const withId = Object.assign({}, it, rule, { id });
    if(rule.slot === 'accessory'){ accessories.push(withId); return; }
    if(!bySlot[rule.slot]) bySlot[rule.slot] = withId;
  });
  const disabledSlots = new Set();
  for(const [blocker, blocked] of Object.entries(EQUIP_SLOT_DISABLED_BY)){
    if(bySlot[blocker]) blocked.forEach(s => disabledSlots.add(s));
  }
  return { bySlot, accessories, disabledSlots };
}
// Renders the equip hub (two tap-to-upload avatar images) followed by every slot as a single
// plain list, one row per slot, grouped under its `group` header (Body, Head & Face, Neck &
// Shoulders, ...) — no boxed grid, no per-slot thumbnails, just an icon + label + whatever's
// currently equipped there ("Empty" if nothing is). Slots are wired live to the long-press
// action sheet's Equip/Unequip toggle: a slot whose guessed item is currently "Equipped" shows
// that item's name; every other slot just shows "Empty" (or "Blocked" if a covering item like a
// full face mask rules it out). Still fully display-only here — no data-id, no click handling —
// the actual equip/unequip action lives on the Inventory card itself (see the itemActionSheet
// wiring further down); this just reflects whatever that toggle last set. Items that DID get
// matched but don't map to any of the fixed body slots (computeEquipSlots' `accessories`
// bucket) are listed as a small chip row underneath instead of being silently dropped.
function renderEquipCompassHtml(items, ids, photos, equipHub){
  const { bySlot, accessories, disabledSlots } = computeEquipSlots(items, ids);
  let lastGroup = null;
  let sectionsHtml = '';
  let rowsBuf = '';
  const flushSection = () => {
    if(lastGroup !== null) sectionsHtml += `<div class="equip-legend-section"><div class="equip-legend-section-title">${escapeHtml(lastGroup)}</div>${rowsBuf}</div>`;
    rowsBuf = '';
  };
  EQUIP_SLOT_RULES.forEach(rule=>{
    if(rule.group !== lastGroup){ flushSection(); lastGroup = rule.group; }
    const isDisabled = disabledSlots.has(rule.slot);
    // A disabled slot never shows a filled item, even if that item's own status still says
    // "Equipped" in Inventory — the blocking item (e.g. a full face mask) physically covers it.
    const item = isDisabled ? null : bySlot[rule.slot];
    const isFilled = !!item;
    const label = isDisabled ? `${rule.label} — blocked` : rule.label;
    const nameHtml = isFilled
      ? `<div class="equip-legend-name">${escapeHtml(item.name)}</div>`
      : `<div class="equip-legend-name is-empty">${isDisabled ? 'Blocked' : 'Empty'}</div>`;
    rowsBuf += `<div class="equip-legend-row${isFilled ? ' is-filled' : ''}">
      <div class="equip-legend-icon${isFilled ? ' is-filled' : ''}">${rule.icon}</div>
      <div class="equip-legend-text">
        <div class="equip-legend-label${isFilled ? ' is-filled' : ''}">${escapeHtml(label)}</div>
        ${nameHtml}
      </div>
    </div>`;
  });
  flushSection();
  const accessoriesHtml = accessories.length
    ? `<div class="equip-accessories-title">Accessories</div><div class="equip-accessories">${accessories.map(a => `<span class="equip-accessory-chip">${escapeHtml(a.name)}</span>`).join('')}</div>`
    : '';
  // The "+ Add image" hub row (two tap-to-upload avatar slots above the slot list) has been
  // removed by request — the Equip screen now starts directly with the slot legend below.
  return `<div class="equip-compass-wrap">
    <div class="equip-legend">${sectionsHtml}</div>
    ${accessoriesHtml}
  </div>`;
}

// ---------- equip-box tap-to-upload handlers ----------
// REMOVED by request: the "+ Add image" hub (two tap-to-upload avatar slots at the top of the
// Equip screen) no longer renders (see renderEquipCompassHtml above), so there's nothing left
// for these listeners to attach to. setEquipHubPhoto (further up this file) is left in place
// but is now unused/dead code — harmless to keep in case the hub is ever brought back, but
// nothing calls it anymore.


