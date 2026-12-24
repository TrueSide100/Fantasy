/* script_pack.js — world pack loader. Load LAST (after script_saal.js).
   Adds "Load world pack" to Story options, saves the pack on the world (world.pack),
   and appends a GAME STATE block (day, age, schedule, who-is-where, places, rules)
   to every story prompt. Needs no changes to other scripts. */

function _packDay(panel){
  try{
    const v = panel.categories.Timeline.data['Current Day'];
    const n = parseInt(String(v).replace(/[^0-9]/g,''), 10);
    return isFinite(n) ? n : null;
  }catch(e){ return null; }
}

function _packResolveCalendar(pack){
  const byId = {}, out = [];
  (pack.calendar || []).forEach(e => byId[e.id] = e);
  const memo = {};
  function dayOf(e, seen){
    if(memo[e.id] !== undefined) return memo[e.id];
    let d = null;
    if(typeof e.day === 'number') d = e.day;
    else if(e.afterEvent && typeof e.plusDays === 'number' && byId[e.afterEvent] && !(seen||[]).includes(e.id)){
      const base = dayOf(byId[e.afterEvent], (seen||[]).concat(e.id));
      if(base != null) d = base + e.plusDays;
    }
    return memo[e.id] = d;
  }
  (pack.calendar || []).forEach(e => out.push({ e, day: dayOf(e) }));
  return out;
}

function packBlock(world, panel){
  const p = world.pack; if(!p) return '';
  const clock = p.clock || {};
  const day = _packDay(panel);
  const startDay = clock.startDay || 1, startAge = clock.startAge || 0, dpy = clock.daysPerYear || 365;
  const age = day != null ? startAge + Math.floor((day - startDay) / dpy) : null;
  const L = [];
  L.push('\n\n=== GAME STATE & WORLD PACK — ' + (p.name || 'world') + ' (engine rules, always obey) ===');
  if(day != null) L.push(`Today is Day ${day}${age != null ? `, the player is age ${age}` : ''}. The sheet's "Current Day" is the single source of truth for the day number; every day-log in memory must match it. Never write or imply a different day.`);
  if(clock.dayParts) L.push(`Time of day moves through: ${clock.dayParts.join(' → ')}. Keep the scene's time of day consistent from reply to reply and never jump backwards. Sleeping ends the day.`);
  if(clock.actionCosts) L.push('Typical time costs: ' + Object.entries(clock.actionCosts).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join('; ') + '. Reflect these — a training session or a class takes real time and uses up the time of day.');
  if(p.setting){
    if(p.setting.hardEndpoint) L.push('Hard endpoint: ' + p.setting.hardEndpoint);
    (p.setting.aiMayNot || []).forEach(r => L.push('You may NOT: ' + r + '.'));
  }
  // calendar
  const cal = _packResolveCalendar(p);
  const dated = cal.filter(c => c.day != null && c.e.status !== 'done' && !c.e.secret);
  const upcoming = day != null ? dated.filter(c => c.day >= day).sort((a, b) => a.day - b.day).slice(0, 4) : [];
  if(upcoming.length) L.push('Upcoming dated events: ' + upcoming.map(c => `Day ${c.day} — ${c.e.name}${day != null ? ` (${c.day - day === 0 ? 'TODAY' : (c.day - day) + ' days left'})` : ''}`).join('; ') + '. Foreshadow them as they near and make them happen on their day, not before.');
  const cond = cal.filter(c => c.day == null && c.e.status !== 'done' && !c.e.secret);
  if(cond.length) L.push('Later story beats, in order (no fixed date; happen when their condition is met, never early): ' + cond.map(c => c.e.name).join(' → '));
  const secret = cal.filter(c => c.e.secret && c.e.status !== 'done');
  if(secret.length) L.push('Hidden background events (the player\'s character cannot know them unless the story reveals them): ' + secret.map(c => c.e.name).join('; '));
  // characters & routines
  const chars = (p.characters || []);
  if(chars.length){
    const pn = {}; (p.places || []).forEach(x => pn[x.id] = x.name);
    L.push('Characters and their daily routines. By the time of day in the scene, each is where their routine says, doing what it says; they do not just appear elsewhere or forget their own schedule. If the player changes the plan, they react in character:');
    chars.forEach(c => {
      const r = (c.routine || []).map(x => `${x.from}${x.to && x.to !== x.from ? '–' + x.to : ''}: ${x.doing} @ ${pn[x.at] || x.at}`).join(' | ');
      L.push(`- ${c.name} (${c.role || ''}${c.traits ? '; ' + c.traits : ''})${r ? ' — ' + r : ''}`);
    });
  }
  if(p.originalClassmates && p.originalClassmates.length) L.push('Original supporting classmates available to use: ' + p.originalClassmates.join(', ') + '.');
  // places
  if(p.places && p.places.length){
    const nm = {}; p.places.forEach(x => nm[x.id] = x.name);
    L.push('Map (a place connects only to those listed; travel between non-adjacent places passes through the ones between and takes time): ' + p.places.map(x => `${x.name} ↔ ${(x.connects || []).map(i => nm[i] || i).join(', ')}`).join(' | '));
  }
  // systems
  const rw = p.systems && p.systems.dailyReward;
  if(rw) L.push(`${rw.name}: ${rw.perDay} reward per in-story day, no more. Quality: ${rw.quality}.${rw.noStorage ? ' No system storage — ' + (rw.note || 'rewards are physical objects.') : ''}`);
  const dj = p.systems && p.systems.dojutsu;
  if(dj) L.push(`Dōjutsu: starts as ${dj.start}; progression ${dj.ladder.join(' → ')}; ${dj.limits}. Never granted automatically: ${(dj.notAutomatic || []).join(', ')}.`);
  return L.join('\n');
}

// --- hook the story prompt ---
if(typeof worldSystemPrompt === 'function' && !window.__packHooked){
  const _origWSP = worldSystemPrompt;
  window.worldSystemPrompt = function(world, memory, panel){
    let s = _origWSP.apply(this, arguments);
    try{ if(world && world.pack) s += packBlock(world, panel || {}); }
    catch(e){ console.warn('[pack] block failed', e); }
    return s;
  };
  window.__packHooked = true;
}

// --- "Load world pack" button in Story options ---
(function(){
  const sheet = document.querySelector('#chatSettingsModal .sheet');
  if(!sheet || document.getElementById('csPackBtn')) return;
  const btn = document.createElement('button');
  btn.className = 'settings-btn'; btn.id = 'csPackBtn'; btn.textContent = 'Load world pack';
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/json,.json'; inp.style.display = 'none';
  const after = document.getElementById('csImportIntoBtn');
  (after && after.parentNode === sheet) ? after.insertAdjacentElement('afterend', btn) : sheet.appendChild(btn);
  sheet.appendChild(inp);
  btn.onclick = () => { document.getElementById('chatSettingsModal').style.display = 'none'; inp.click(); };
  inp.onchange = async () => {
    const file = inp.files[0]; inp.value = ''; if(!file) return;
    try{
      const pack = JSON.parse(await file.text());
      if(!pack || !pack.packVersion || !pack.clock) throw new Error('not a world pack file');
      const world = await getWorld(state.chattingId);
      if(!world) throw new Error('open a story first');
      world.pack = pack;
      await saveWorld(world);
      alert('World pack loaded: ' + (pack.name || pack.id));
    }catch(e){ alert('Pack failed: ' + e.message); }
  };
})();
