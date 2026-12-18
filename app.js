(() => {
  const SEED = window.MIAM_SEED;
  const { RAYONS, CATS, NON_FOOD } = SEED;
  const STORE = /[?&]local\b/.test(location.search) ? 'miam-local' : 'miam-v1';
  const CFG = window.MIAM_CONFIG || {};
  // ?local dans l'adresse : mode local, pour tester sans toucher aux données partagées
  const ONLINE = !!(CFG.supabaseUrl && CFG.supabaseKey && window.supabase && window.MiamSync) && !/[?&]local\b/.test(location.search);
  // Ordre d'affichage : la collation (fin d'après-midi) s'affiche sous le midi et le soir
  const MEALS = ['matin', 'midi', 'soir', 'collation'];
  const MEAL_LABEL = { matin: '☕ Matin', midi: '☀️ Midi', soir: '🌙 Soir' };
  MEAL_LABEL.collation = '🍎 Collation';
  const MEAL_SHORT = { matin: '☕ Matin', midi: '☀️ Midi', soir: '🌙 Soir', collation: '🍎 Coll.' };
  const TYPES = ['repas', 'matin', 'collation'];
  const TYPE_LABEL = { repas: '🍽️ Midi / soir', matin: '☕ Matin', collation: '🍎 Collation' };
  const TYPE_OF = { repas: 'midi / soir', matin: 'du matin', collation: 'de collation' };
  const mealType = (m) => (m === 'matin' || m === 'collation' ? m : 'repas');
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

  // ---------- utilitaires ----------
  const $ = (s) => document.querySelector(s);
  const uid = () => Math.random().toString(36).slice(2, 9);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const dayLabel = (s, opts = { weekday: 'long', day: 'numeric', month: 'short' }) => cap(parseIso(s).toLocaleDateString('fr-FR', opts));
  const nextMonday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return addDays(d, ((8 - d.getDay()) % 7) || 7); };
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

  // ---------- état ----------
  const thisMonday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return addDays(d, -((d.getDay() + 6) % 7)); };
  const todayIso = () => iso(new Date());
  // Une période = un planning + sa liste de courses (produits ajoutés, quantités modifiées, cases cochées)
  function makePeriod(start, end, from) {
    return {
      id: 'p' + uid(),
      plan: {
        start, end,
        meals: from ? clone(from.plan.meals) : { matin: true, midi: true, soir: true, collation: true },
        ideas: from ? from.plan.ideas.map((i) => ({ ...i, id: uid() })) : SEED.defaultIdeas.filter((id) => state.recipes.some((r) => r.id === id)).map((id) => ({ id: uid(), recipeId: id, label: null })),
        sides: from ? clone(from.plan.sides) : { laitier: true, fruit: true },
        dayMeals: {}, slots: {},
      },
      list: null, extras: [], qty: {}, checked: {},
    };
  }
  function seedState() {
    return {
      v: 6,
      profiles: clone(SEED.profiles),
      recipes: clone(SEED.recipes),
      periods: [], curId: null, pantry: [],
      chat: [{ who: 'bot', text: 'Bonjour 👋 Je suis l’assistant de Miam. Demande-moi de modifier le planning, par exemple : « Remplace les salades de pâtes par du taboulé et mets à jour la liste ».' }],
    };
  }
  // Raccourcis : state.plan, state.list… désignent la période sélectionnée
  function bindState(s) {
    const cur = () => s.periods.find((p) => p.id === s.curId) || null;
    for (const f of ['plan', 'list', 'extras', 'qty', 'checked', 'checkedAt'])
      Object.defineProperty(s, f, { configurable: true, enumerable: false, get: () => cur()?.[f] ?? null, set: (v) => { const c = cur(); if (c) c[f] = v; } });
    return s;
  }
  const sortedPeriods = () => [...state.periods].sort((a, b) => a.plan.start.localeCompare(b.plan.start));
  const periodStatus = (p) => { const t = todayIso(); return p.plan.end < t ? 'past' : p.plan.start > t ? 'next' : 'now'; };
  // Par défaut : la période en cours, sinon la prochaine, sinon la dernière passée
  function defaultPeriodId() {
    const ps = sortedPeriods();
    return (ps.find((p) => periodStatus(p) === 'now') || ps.find((p) => periodStatus(p) === 'next') || ps[ps.length - 1])?.id || null;
  }
  const overlapWith = (start, end, exceptId) => state.periods.find((p) => p.id !== exceptId && p.plan.start <= end && start <= p.plan.end);
  const shortRange = (a, b) => { const o = { day: 'numeric', month: 'short' }; return `${parseIso(a).getMonth() === parseIso(b).getMonth() ? parseIso(a).getDate() : dayLabel(a, o)} → ${dayLabel(b, o)}`; };

  // ---------- placard (réserve commune à toutes les périodes) ----------
  // Article : { id, name, v, u, tags: { 'période|clé': quantité ajoutée en cochant la liste } }
  const tagSum = (pa, pid) => Object.entries(pa.tags || {}).reduce((t, [k, x]) => t + (k.startsWith(pid + '|') ? x : 0), 0);
  const findPantry = (name) => state.pantry.find((x) => norm(x.name) === norm(name));
  // Répartit le placard sur les périodes en cours et à venir, dans l'ordre :
  // chaque période ne compte pas ce qu'elle a elle-même acheté, et les suivantes ne comptent pas ce que les précédentes consomment.
  function pantryAlloc() {
    const rem = Object.fromEntries(state.pantry.map((x) => [x.id, Math.max(0, +x.v || 0)]));
    const out = {};
    for (const P of sortedPeriods()) {
      if (periodStatus(P) === 'past') continue;
      const res = (out[P.id] = {});
      for (const it of P.list?.items || []) {
        const pa = findPantry(it.name); if (!pa) continue;
        const avail = rem[pa.id] - tagSum(pa, P.id); if (avail <= 0) continue;
        const availIt = convert(it, avail, pa.u, it.unit || 'g'); if (availIt == null) continue;
        const d = Math.min(availIt, it.total); if (d <= 0) continue;
        res[it.key] = { d, pantryId: pa.id };
        rem[pa.id] -= convert(it, d, it.unit || 'g', pa.u) ?? 0;
      }
      for (const pa of state.pantry) rem[pa.id] -= tagSum(pa, P.id);
    }
    return out;
  }
  // Besoin total de la période, sans le détail entre parenthèses (« 12 œufs »)
  const needText = (it) => fmtQty({ ...it, total: it.need }, false).replace(/ \(.*\)$/, '');
  const dedText = (it, x) => (it.unitWeight ? `${Math.round(x / it.unitWeight * 10) / 10} ${it.unitLabel || 'pièces'}` : fmtAmt(x, it.unit || 'g'));
  const fmtAmt = (x, u) => (UNIT_F[u] && x >= 1000 ? fmtUser(Math.round(x / 10) / 100, u === 'g' ? 'kg' : 'L') : fmtUser(u === 'pièce' || u === 'portion' ? Math.round(x * 10) / 10 : roundQ(x), u));
  // Coche / décoche : ce qui est acheté va au placard (et en ressort si on décoche)
  function setChecked(key, on, it) {
    state.checked[key] = on;
    if (state.checkedAt) state.checkedAt[key] = Date.now(); else state.checkedAt = { [key]: Date.now() };
    const tag = state.curId + '|' + key;
    if (!on) {
      const pa = state.pantry.find((x) => x.tags?.[tag] != null);
      if (pa) { pa.v = Math.max(0, roundQ(pa.v - pa.tags[tag]) || 0); delete pa.tags[tag]; pa.t = Date.now(); }
      return;
    }
    if (!it || !(it.buy?.v > 0)) return;
    let pa = findPantry(it.name);
    if (!pa) { pa = { id: uid(), name: it.name, v: 0, u: it.buy.u, tags: {} }; state.pantry.push(pa); }
    const add = convert(it, it.buy.v, it.buy.u, pa.u);
    if (add == null) return toast(`${it.name} : unité différente du placard, mets-le à jour à la main`);
    pa.tags ??= {}; pa.tags[tag] = add; pa.v = roundQ((+pa.v || 0) + add); pa.t = Date.now();
    toast(`🧺 ${it.name} ajouté au placard`);
  }

  // ---------- documents (stockage local + partage) ----------
  // L'état est découpé en documents : profils, recettes, placard, discussion, et 2 par période
  // (p:<id> = planning + liste, pc:<id> = cases cochées, à part pour pouvoir cocher à deux en magasin).
  function toDocs(s = state) {
    const d = { ...(s.orphans || {}), profiles: s.profiles, recipes: s.recipes, chat: s.chat, settings: s.settings, pantry: { items: s.pantry, del: s.pantryDel || {} } };
    for (const p of s.periods) {
      d['p:' + p.id] = { plan: p.plan, list: p.list, extras: p.extras, qty: p.qty };
      d['pc:' + p.id] = { checked: p.checked || {}, at: p.checkedAt || {} };
    }
    return d;
  }
  function fromDocs(d, curId) {
    const s = { v: 7, profiles: d.profiles || clone(SEED.profiles), recipes: d.recipes || clone(SEED.recipes), chat: d.chat || seedState().chat, settings: { noCook: [], batch: 2, ...(d.settings || {}) },
      pantry: d.pantry?.items || [], pantryDel: d.pantry?.del || {}, periods: [], orphans: {}, curId: null };
    for (const [k, v] of Object.entries(d)) {
      if (k.startsWith('p:') && v?.plan) { const id = k.slice(2); const c = d['pc:' + id] || {}; s.periods.push({ id, ...v, extras: v.extras || [], qty: v.qty || {}, checked: c.checked || {}, checkedAt: c.at || {} }); }
      else if (k.startsWith('pc:') && !d['p:' + k.slice(3)]) s.orphans[k] = v; // arrivé avant son planning
    }
    bindState(s);
    s.curId = s.periods.some((p) => p.id === curId) ? curId : null;
    return s;
  }
  // Fusion quand les deux téléphones ont modifié le même document en même temps
  function mergeDoc(key, local, remote) {
    if (key.startsWith('pc:')) {
      const L = local || {}, R = remote || {}; const checked = {}, at = {};
      for (const k of new Set([...Object.keys(L.checked || {}), ...Object.keys(R.checked || {})])) {
        const lt = L.at?.[k] || 0, rt = R.at?.[k] || 0;
        const src = lt >= rt && k in (L.checked || {}) ? L : R; checked[k] = !!src.checked?.[k]; at[k] = Math.max(lt, rt);
      }
      return { checked, at };
    }
    if (key === 'pantry') {
      const items = {}; for (const x of [...(remote?.items || []), ...(local?.items || [])]) { const o = items[x.id]; if (!o || (x.t || 0) >= (o.t || 0)) items[x.id] = x; }
      const del = { ...(remote?.del || {}) }; for (const [k, t] of Object.entries(local?.del || {})) del[k] = Math.max(del[k] || 0, t);
      return { items: Object.values(items).filter((x) => !(del[x.id] >= (x.t || 0))), del };
    }
    return null; // sinon : la dernière modification gagne
  }
  // Remplacement complet (démo, effacement, import) : on marque l'ancien placard comme supprimé
  function replaceState(next) {
    const now = Date.now(); next.pantryDel = { ...(state.pantryDel || {}), ...(next.pantryDel || {}) };
    for (const x of state.pantry) if (!next.pantry.some((y) => y.id === x.id)) next.pantryDel[x.id] = now;
    state = next; return state;
  }
  function applyRemote(key, data) {
    const d = toDocs(); if (data == null) delete d[key]; else d[key] = data;
    const cur = state.curId; state = fromDocs(d, cur); if (!state.curId) state.curId = defaultPeriodId();
    localStorage.setItem(STORE, JSON.stringify(toDocs())); renderSoon();
  }
  // Pas de rendu pendant qu'on tape dans un champ : on attend qu'il perde le focus
  let renderPending = false;
  function renderSoon() {
    const a = document.activeElement;
    if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName) && a.closest('#view, #sheet')) { renderPending = true; return; }
    renderPending = false; if (booted) { render(); if (ui.sheet?.kind === 'dish') renderSheet(); }
  }
  document.addEventListener('focusout', () => setTimeout(() => { if (renderPending) renderSoon(); }, 50));

  // Emoji de recette : au toucher le champ se vide (l'ancien reste en grisé), on garde le dernier emoji tapé,
  // et si rien n'est choisi l'ancien revient.
  const lastGrapheme = (v) => {
    if (window.Intl?.Segmenter) { const g = [...new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(v)]; return g.length ? g[g.length - 1].segment : ''; }
    return [...v].slice(-1).join('');
  };
  document.addEventListener('focusin', (e) => {
    const el = e.target; if (!el.classList?.contains('emoji-in')) return;
    el.dataset.prev = el.value || el.dataset.prev || '🍽️'; el.placeholder = el.dataset.prev; el.value = '';
  });
  document.addEventListener('input', (e) => {
    const el = e.target; if (!el.classList?.contains('emoji-in')) return;
    const v = lastGrapheme(el.value.trim()); el.value = v;
    if (v && ui.draft) { ui.draft.emoji = v; el.dataset.prev = v; el.blur(); }
  });
  document.addEventListener('focusout', (e) => {
    const el = e.target; if (!el.classList?.contains('emoji-in')) return;
    if (!el.value.trim()) el.value = el.dataset.prev || '🍽️';
    if (ui.draft) ui.draft.emoji = el.value;
  });

  let booted = false;
  let state = (() => { try { const d = JSON.parse(localStorage.getItem(STORE)); return d ? fromDocs(d) : null; } catch (e) { return null; } })();
  const hadLocal = !!state;
  if (!state) state = fromDocs({});
  state.curId = defaultPeriodId();
  const ui = { tab: 'planning', moving: null, sheet: null, draft: null, extraOpen: false, editQty: null, sync: ONLINE ? 'pending' : 'local' };
  const save = () => { localStorage.setItem(STORE, JSON.stringify(toDocs())); if (ONLINE) MiamSync.schedule(); };

  // ---------- modèle ----------
  const recipeById = (id) => state.recipes.find((r) => r.id === id);
  function dayList() {
    const out = []; let d = parseIso(state.plan.start); const end = parseIso(state.plan.end);
    while (d <= end && out.length < 42) { out.push(iso(d)); d = addDays(d, 1); }
    return out;
  }
  const activeMeals = () => MEALS.filter((m) => state.plan.meals[m]);
  // Repas d'un jour : réglage général de la période, sauf si ce jour a été modifié (repas retiré ou ajouté)
  const mealsForDay = (d) => MEALS.filter((m) => { const o = state.plan.dayMeals[d]?.[m]; return o === undefined ? state.plan.meals[m] : o; });
  const slotKeys = () => dayList().flatMap((d) => mealsForDay(d).map((m) => `${d}|${m}`));
  // Laitage + fruit des repas midi/soir
  // Desserts des repas midi/soir : comptés en portions (pas de produit précis)
  const SIDES = {
    laitier: { emoji: '🥛', label: 'Laitage', listName: 'Yaourts / laitages (desserts)', rayon: 'CF' },
    fruit: { emoji: '🍎', label: 'Fruit', listName: 'Fruits (desserts)', rayon: 'FL' },
  };
  // Dessert pris ou non par chaque personne (profil), par défaut oui
  const wantsDessert = (e, meal, side) => state.profiles[e]?.desserts?.[meal]?.[side] !== false;
  // Dessert d'une personne pour un repas : choix fait sur ce repas, sinon dessert du repas × réglage du profil
  const takesDessert = (s, e, meal, side) => {
    const o = s.dess?.[e]?.[side]; if (o !== undefined) return o;
    return !!s[side] && wantsDessert(e, meal, side);
  };
  function clearDess(s, side) {
    if (!s.dess) return;
    for (const e of Object.keys(s.dess)) { if (side) delete s.dess[e][side]; if (!side || !Object.keys(s.dess[e]).length) delete s.dess[e]; }
    if (!Object.keys(s.dess).length) delete s.dess;
  }
  function ensureSides(k) {
    const s = getSlot(k); if (mealType(k.split('|')[1]) !== 'repas') return;
    for (const side of Object.keys(SIDES)) if (s[side] === undefined) s[side] = !!state.plan.sides[side];
  }

  // ---------- différences entre personnes ----------
  // s.custom = { sim: { proteine: 'Filets de maquereau' }, man: {…} } : remplace, pour une personne, les ingrédients d'une catégorie
  const DEFAULT_RAYON = { proteine: 'BP', feculent: 'EP', legume: 'FL', laitier: 'CF', fruit: 'FL', mg: 'EP' };
  function knownIng(name) {
    const n = norm(name);
    for (const r of state.recipes) for (const i of r.ingredients) if (norm(i.name) === n && i.cat !== 'placard') return i;
    return null;
  }
  const allIngNames = () => [...new Set([...SEED.commonSwaps, ...state.recipes.flatMap((r) => r.ingredients.filter((i) => CATS[i.cat]).map((i) => i.name))])].sort((a, b) => a.localeCompare(b, 'fr'));
  const hasCustom = (s) => ['sim', 'man'].some((e) => Object.keys(s.custom?.[e] || {}).length);
  function effIngredients(r, s, e) {
    const cust = s.custom?.[e]; if (!cust || !Object.keys(cust).length) return r.ingredients;
    const out = r.ingredients.filter((i) => !cust[i.cat]);
    for (const [cat, name] of Object.entries(cust)) {
      if (!r.ingredients.some((i) => i.cat === cat)) continue;
      const kn = knownIng(name);
      out.push({ name, cat, share: 1, factor: kn && kn.cat === cat ? (kn.factor || 1) : 1, rayon: kn?.rayon || DEFAULT_RAYON[cat] || 'EP',
        unit: kn?.unit, unitWeight: kn?.unitWeight, unitLabel: kn?.unitLabel, approx: kn?.approx, custom: e });
    }
    return out;
  }
  const ideaType = (i) => { const r = recipeById(i.recipeId); return r ? (r.type || 'repas') : (i.type || 'repas'); };
  function getSlot(k) {
    return (state.plan.slots[k] ??= { recipeId: null, label: null, eaters: { sim: true, man: true }, guests: 0 });
  }
  const slotName = (s) => { const r = s && recipeById(s.recipeId); return r ? `${r.emoji} ${r.name}` : (s && s.label) || null; };
  const ideaName = (i) => { const r = recipeById(i.recipeId); return r ? `${r.emoji} ${r.name}` : i.label; };
  const shortSlot = (k) => { const [d, m] = k.split('|'); return `${dayLabel(d, { weekday: 'long' }).toLowerCase()} ${m}`; };

  // Signature des plats de la période : pour vérifier qu'une nouvelle répartition change bien quelque chose
  const planSig = () => slotKeys().map((k) => { const sl = state.plan.slots[k]; return sl ? (sl.recipeId || sl.label || '') : ''; }).join('|');
  function distribute() {
    if (!state.plan.ideas.length) return toast('Ajoute d’abord des idées de menu');
    const before = planSig(); let res;
    // Tirage au hasard : on recommence (quelques essais) si on retombe exactement sur la répartition précédente
    for (let i = 0; i < 12; i++) { res = fillPlan(); if (planSig() !== before) break; }
    save(); render();
    const { filled, empty, short, skipped } = res;
    toast((skipped.length ? `✨ ${filled} repas remplis · pas d’idée : ${skipped.join(', ')}` : `✨ Idées réparties sur ${filled} repas`)
      + (short ? ` · ${short} vide${short > 1 ? 's' : ''} (limite de repas des recettes atteinte)` : '')
      + (empty ? ` · ${empty} sans cuisine laissé${empty > 1 ? 's' : ''} vide${empty > 1 ? 's' : ''}` : ''));
  }
  function fillPlan() {
    let filled = 0, empty = 0, short = 0; const skipped = [];
    // On repart de zéro : plats, différences et desserts de la répartition précédente sont effacés
    // (qui mange et les invités sont gardés)
    for (const k of slotKeys()) {
      const sl = state.plan.slots[k]; if (!sl) continue;
      sl.recipeId = null; sl.label = null; sl.custom = {}; clearDess(sl);
      if (mealType(k.split('|')[1]) === 'repas') for (const side of Object.keys(SIDES)) sl[side] = !!state.plan.sides[side];
    }
    // Pots séparés : idées du matin → matin ; idées midi/soir → midi et soir ; collations → collation
    for (const type of TYPES) {
      const keys = slotKeys().filter((k) => mealType(k.split('|')[1]) === type);
      if (!keys.length) continue;
      const ideas = state.plan.ideas.filter((i) => ideaType(i) === type);
      if (!ideas.length) { skipped.push(TYPE_LABEL[type].slice(2).trim().toLowerCase()); continue; }
      if (type === 'repas') {
        const r = distributeRepas(keys, ideas); filled += r.filled; empty += r.empty; short += r.short;
        keys.forEach(ensureSides);
        continue;
      }
      const seq = [];
      while (seq.length < keys.length) {
        const batch = shuffle([...ideas]);
        if (seq.length && batch.length > 1 && batch[0].id === seq[seq.length - 1].id) batch.push(batch.shift());
        seq.push(...batch);
      }
      keys.forEach((k, i) => { const s = getSlot(k); s.recipeId = seq[i].recipeId; s.label = seq[i].recipeId ? null : seq[i].label; });
      filled += keys.length;
    }
    return { filled, empty, short, skipped };
  }

  // ---------- batch cooking ----------
  // Les repas d'une même préparation restent sur des jours proches : au plus 2 jours après la cuisson
  const BATCH_WINDOW = 2;
  const dayNum = (d) => Math.round(parseIso(d).getTime() / 86400000);
  const isNoCook = (d) => (state.settings.noCook || []).includes(parseIso(d).getDay());
  // Midi / soir : on cuisine une recette pour plusieurs repas sur des jours proches,
  // en alternant deux plats pour varier (A B A B C D C D…). Les jours sans cuisine ne reçoivent que des restes.
  function distributeRepas(keys, ideas) {
    const batch = Math.max(1, +state.settings.batch || 1);
    let queue = []; const open = []; const reserved = new Set(); let prev = null; let filled = 0, empty = 0, short = 0;
    // Limite de la fiche recette : nombre de repas maximum sur la période (sinon sans limite)
    const rest = Object.fromEntries(ideas.map((x) => [x.id, Math.max(1, +recipeById(x.recipeId)?.maxMeals || Infinity)]));
    const take = () => {
      const ok = ideas.filter((x) => rest[x.id] > 0); if (!ok.length) return null;
      queue = queue.filter((x) => rest[x.id] > 0);
      if (!queue.length) queue = shuffle([...ok]);
      let i = queue.findIndex((x) => x.id !== prev && !open.some((o) => o.idea.id === x.id));
      if (i < 0) i = queue.findIndex((x) => x.id !== prev);
      return queue.splice(Math.max(0, i), 1)[0];
    };
    keys.forEach((k, idx) => {
      const day = k.split('|')[0]; const n = dayNum(day); const noCook = isNoCook(day);
      for (let i = open.length - 1; i >= 0; i--) if (open[i].left <= 0 || n > open[i].until) open.splice(i, 1);
      let idea = null;
      if (noCook) {
        // Restes : d'abord ceux mis de côté pour ce jour, sinon n'importe lesquels
        const o = open.filter((x) => x.idea.id !== prev).sort((a, b) => b.reserved - a.reserved || a.until - b.until)[0] || open[0];
        if (o) { idea = o.idea; o.left--; if (o.reserved > 0) o.reserved--; }
      } else {
        const o = open.filter((x) => x.idea.id !== prev && x.left - x.reserved > 0).sort((a, b) => a.last - b.last || a.until - b.until)[0];
        if (o) { idea = o.idea; o.left--; o.last = idx; }
        else {
          idea = take();
          if (idea) {
            const until = n + BATCH_WINDOW; const cap = rest[idea.id] - 1; // repas encore possibles après celui-ci
            // Portions en plus pour les repas sans cuisine à venir sur les jours proches
            const ahead = keys.map((x, j) => [x, j]).filter(([x, j]) => j > idx && !reserved.has(j) && isNoCook(x.split('|')[0]) && dayNum(x.split('|')[0]) <= until).slice(0, cap);
            ahead.forEach(([, j]) => reserved.add(j));
            const left = Math.min((batch - 1) + ahead.length, cap);
            if (left > 0 && until >= n) open.push({ idea, left, reserved: ahead.length, until, last: idx });
          } else short++;
        }
      }
      const sl = getSlot(k);
      if (idea) { sl.recipeId = idea.recipeId; sl.label = idea.recipeId ? null : idea.label; filled++; rest[idea.id]--; }
      else { sl.recipeId = null; sl.label = null; if (noCook) empty++; }
      prev = idea ? idea.id : null;
    });
    return { filled, empty, short };
  }
  // Ce repas est-il un reste d'une préparation précédente (même plat, encore conservable) ?
  function isLeftover(k) {
    const s = state.plan.slots[k]; const name = slotName(s || {}); if (!name || mealType(k.split('|')[1]) !== 'repas') return false;
    const keys = slotKeys(); const i = keys.indexOf(k); const n = dayNum(k.split('|')[0]);
    const keep = BATCH_WINDOW;
    for (let j = i - 1; j >= 0; j--) {
      const kk = keys[j]; if (mealType(kk.split('|')[1]) !== 'repas') continue;
      if (n - dayNum(kk.split('|')[0]) > keep) break;
      if (slotName(state.plan.slots[kk] || {}) === name) return true;
    }
    return false;
  }

  function planStats() {
    let meals = 0, sim = 0, man = 0, guests = 0;
    for (const k of slotKeys()) {
      const s = state.plan.slots[k]; if (!s || !slotName(s)) continue;
      const n = (s.eaters.sim ? 1 : 0) + (s.eaters.man ? 1 : 0) + (s.guests || 0); if (!n) continue;
      meals++; if (s.eaters.sim) sim++; if (s.eaters.man) man++; guests += s.guests || 0;
    }
    return { meals, sim, man, guests, total: sim + man + guests };
  }

  const planHash = () => JSON.stringify([state.plan.start, state.plan.end, state.plan.meals, slotKeys().map((k) => state.plan.slots[k] || null), state.profiles, state.recipes]);

  function computeList() {
    const items = {}; const placard = new Set(); const missing = []; let meals = 0;
    for (const k of slotKeys()) {
      const s = state.plan.slots[k]; if (!s || (!slotName(s) && !s.laitier && !s.fruit && !s.dess)) continue;
      const meal = k.split('|')[1];
      const eaters = [...['sim', 'man'].filter((e) => s.eaters[e]), ...Array(s.guests || 0).fill('invite')];
      if (!eaters.length) continue;
      // Desserts midi / soir : une portion de laitage et/ou de fruit par personne
      // Desserts midi / soir : une ligne par personne (portions), les invités ensemble
      if (mealType(meal) === 'repas') for (const [side, def] of Object.entries(SIDES)) {
        for (const e of new Set(eaters)) {
          const n = e === 'invite' ? (s[side] && wantsDessert('invite', meal, side) ? s.guests || 0 : 0) : (takesDessert(s, e, meal, side) ? 1 : 0);
          if (!n) continue;
          const key = `dessert_${side}_${e}`; const who = e === 'invite' ? 'invités' : state.profiles[e].name;
          const it = (items[key] ??= { key, name: `${def.listName.replace(' (desserts)', '')} · ${who}`, rayon: def.rayon, unit: 'portion', total: 0, from: [] });
          it.total += n; const lab = `Dessert du ${meal}`; if (!it.from.includes(lab)) it.from.push(lab);
        }
      }
      if (!slotName(s)) continue;
      const r = recipeById(s.recipeId);
      if (!r) { missing.push(`${s.label} (${shortSlot(k)})`); continue; }
      meals++;
      // Chaque personne a sa propre liste d'ingrédients (différences Sim / Man)
      for (const e of eaters) for (const ing of effIngredients(r, s, e)) {
        if (ing.cat === 'placard') { placard.add(ing.name); continue; }
        const q = ing.cat === 'fixe' ? (+ing.qty || 0) : (state.profiles[e].needs[meal][ing.cat] || 0) * (+ing.share || 0) * (+ing.factor || 1);
        const key = norm(ing.name); const lab = ing.custom ? `${r.name} (${state.profiles[ing.custom].name})` : r.name;
        const it = (items[key] ??= { key, name: ing.name, rayon: ing.rayon || 'EP', unit: ing.unit || 'g', unitWeight: ing.unitWeight, unitLabel: ing.unitLabel, approx: ing.approx, total: 0, from: [] });
        it.total += q; if (!it.from.includes(lab)) it.from.push(lab);
      }
    }
    const order = Object.keys(RAYONS);
    const list = Object.values(items).filter((i) => i.total > 0)
      .sort((a, b) => order.indexOf(a.rayon) - order.indexOf(b.rayon) || a.name.localeCompare(b.name, 'fr'));
    return { items: list, placard: [...placard].sort((a, b) => a.localeCompare(b, 'fr')), missing, meals };
  }
  function generateList() {
    const L = computeList();
    state.list = { ...L, at: Date.now(), hash: planHash(), start: state.plan.start, end: state.plan.end };
    // On garde les coches des produits ajoutés à la main, on remet à zéro le reste
    // (décochées plutôt que supprimées, pour que l'autre téléphone suive)
    for (const k of Object.keys(state.checked)) if (!k.startsWith('x_') && state.checked[k]) { state.checked[k] = false; state.checkedAt[k] = Date.now(); }
    // Ce qui a déjà été acheté reste au placard et vient maintenant en déduction de la nouvelle liste
    for (const pa of state.pantry) for (const t of Object.keys(pa.tags || {})) if (t.startsWith(state.curId + '|') && !t.startsWith(state.curId + '|x_')) delete pa.tags[t];
    // Quantités modifiées : on garde l'unité choisie (pièce, kg…) et on recalcule la valeur
    for (const [k, ov] of Object.entries(state.qty)) {
      const it = L.items.find((i) => i.key === k);
      const a = it && autoQty(it); const nv = a && convert(it, a.v, a.u, ov.u);
      if (nv == null) delete state.qty[k]; else state.qty[k] = { v: nv, u: ov.u };
    }
    save();
  }

  // ---------- quantités modifiables ----------
  const UNITS = ['portion', 'g', 'kg', 'ml', 'L', 'pièce', 'paquet', 'boîte', 'bouteille', 'botte'];
  const UNIT_F = { g: 1, kg: 1000, ml: 1, L: 1000 };
  const plural = (u, v) => (UNIT_F[u] || v <= 1 ? u : u === 'boîte' ? 'boîtes' : u + 's');
  const fmtNum = (v) => (+v).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  const fmtUser = (v, u) => `${fmtNum(v)} ${plural(u, v)}`;
  const roundQ = (x) => (x >= 100 ? Math.ceil(x / 10) * 10 : x >= 10 ? Math.ceil(x) : Math.round(x * 100) / 100);
  const pieceWeight = (it) => it.unitWeight || it.approx || null;
  // Quantité calculée, exprimée dans son unité naturelle
  function autoQty(it) {
    if (it.unitWeight) return { v: Math.max(1, Math.ceil(it.total / it.unitWeight - 0.15)), u: 'pièce' };
    if (it.unit === 'pièce' || it.unit === 'botte' || it.unit === 'portion') return { v: Math.ceil(it.total - 0.01), u: it.unit };
    return { v: roundQ(it.total), u: it.unit || 'g' };
  }
  // Conversion poids ↔ volume ↔ pièces (quand le poids d'une pièce est connu)
  function convert(it, v, from, to) {
    if (from === to) return v;
    const pw = pieceWeight(it);
    const g = UNIT_F[from] ? v * UNIT_F[from] : from === 'pièce' && pw ? v * pw : null;
    if (g == null) return null;
    if (UNIT_F[to]) return roundQ(g / UNIT_F[to]) || Math.round((g / UNIT_F[to]) * 100) / 100;
    if (to === 'pièce' && pw) return Math.max(1, Math.round(g / pw));
    return null;
  }

  function fmtG(v, u) {
    const r = v >= 100 ? Math.ceil(v / 10) * 10 : Math.ceil(v / 5) * 5;
    if (r >= 1000) return (r / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + (u === 'ml' ? ' L' : ' kg');
    return `${r} ${u}`;
  }
  function fmtQty(it, html = true) {
    const sm = (t) => html ? ` <small>(${t})</small>` : ` (${t})`;
    if (it.unitWeight) { const n = Math.max(1, Math.ceil(it.total / it.unitWeight - 0.15)); return `${n} ${it.unitLabel || 'pièces'}${sm('≈ ' + fmtG(n * it.unitWeight, 'g'))}`; }
    if (it.unit === 'pièce' || it.unit === 'botte' || it.unit === 'portion') { const n = Math.ceil(it.total - 0.01); return `${n} ${it.unit}${n > 1 ? 's' : ''}`; }
    let s = fmtG(it.total, it.unit || 'g');
    if (it.approx) { const n = Math.max(1, Math.round(it.total / it.approx)); s += sm(`≈ ${n} pièce${n > 1 ? 's' : ''}`); }
    return s;
  }

  // ---------- rendu ----------
  const TABS = [
    ['planning', '📅', 'Planning'], ['courses', '🛒', 'Courses'], ['assistant', '💬', 'Assistant'],
    ['recettes', '📖', 'Recettes'], ['profils', '👥', 'Profils'],
  ];
  const SYNC_LABEL = { ok: '☁️ Synchronisé', pending: '⏳ Envoi…', offline: '📴 Hors ligne', local: '📱 Sur ce téléphone' };
  function setSync(st) { ui.sync = st; const b = $('#syncBadge'); if (b) { b.textContent = SYNC_LABEL[st] || ''; b.className = 'sync ' + st; } }
  function render() {
    setSync(ui.sync);
    const hasP = !!state.plan;
    const st = hasP ? planStats() : null;
    $('#subtitle').textContent = hasP ? `${dayLabel(state.plan.start, { day: 'numeric', month: 'short' })} → ${dayLabel(state.plan.end, { day: 'numeric', month: 'short' })} · ${st.meals} repas · ${st.total} portions` : 'Aucune période planifiée';
    const stale = hasP && state.list && state.list.hash !== planHash();
    $('#tabs').innerHTML = TABS.map(([id, e, l]) => `<button class="${ui.tab === id ? 'on' : ''}" data-action="tab" data-tab="${id}"><span class="e">${e}</span>${l}${id === 'courses' && stale ? '<i class="dot"></i>' : ''}</button>`).join('');
    const V = { planning: viewPlanning, courses: viewCourses, assistant: viewAssistant, recettes: viewRecettes, profils: viewProfils }[ui.tab];
    $('#view').innerHTML = !hasP && (ui.tab === 'planning' || ui.tab === 'courses') ? (ui.tab === 'courses' && ui.pantry ? periodBar() + pantryButton() + viewPantry() : periodBar() + (ui.tab === 'courses' ? pantryButton() : '') + viewNoPeriod()) : V();
    // Centre la période choisie dans la rangée, sans faire défiler la page
    const pill = $('.pill.on'), row = pill?.parentElement;
    if (row) row.scrollLeft = pill.offsetLeft - row.offsetLeft - (row.clientWidth - pill.clientWidth) / 2;
    if (ui.tab === 'assistant' && ui.chatBottom) { ui.chatBottom = false; window.scrollTo(0, document.body.scrollHeight); }
  }

  function pantryButton() {
    const n = state.pantry.filter((x) => x.v > 0).length;
    return `<button class="pantry-btn ${ui.pantry ? 'on' : ''}" data-action="${ui.pantry ? 'close-pantry' : 'open-pantry'}"><span>🧺 Placard <small>${n} produit${n > 1 ? 's' : ''} en réserve</small></span><span>${ui.pantry ? '← Retour à la liste' : 'Ouvrir →'}</span></button>`;
  }
  function periodBar() {
    const ps = sortedPeriods();
    const tag = { now: 'En cours', next: 'À venir', past: 'Passée' };
    return `<div class="pbar">
      <div class="pills">${ps.map((p) => { const stt = periodStatus(p); return `<button class="pill ${p.id === state.curId ? 'on' : ''} ${stt}" data-action="pick-period" data-id="${p.id}">${shortRange(p.plan.start, p.plan.end)}<small>${tag[stt]}${p.list ? ' · 🛒' : ''}</small></button>`; }).join('') || '<span class="muted" style="margin:0">Aucune période</span>'}</div>
      <button class="plus" data-action="new-period" aria-label="Nouvelle période" title="Nouvelle période">+</button>
    </div>`;
  }
  function viewNoPeriod() {
    return `<section class="card empty-period"><div class="big">📆</div><h2 style="justify-content:center">Aucune période planifiée</h2>
      <p class="muted">Crée une période (une semaine par exemple) : elle aura son planning et sa liste de courses.</p>
      <button class="btn primary" style="margin-top:10px" data-action="new-period">+ Nouvelle période</button></section>`;
  }
  function sheetPeriod() {
    const ps = sortedPeriods(); const last = ps[ps.length - 1];
    const after = last ? iso(addDays(parseIso(last.plan.end), 1)) : null;
    const start = after && after > iso(thisMonday()) ? after : iso(thisMonday());
    const from = state.plan ? state.periods.find((p) => p.id === state.curId) : last;
    return `<h2>📆 Nouvelle période</h2>
      <p class="muted">Une période a son propre planning et sa propre liste de courses.</p>
      <div class="row2" style="margin-top:10px">
        <label>Du<input type="date" id="npStart" value="${start}"></label>
        <label>Au<input type="date" id="npEnd" value="${iso(addDays(parseIso(start), 6))}"></label>
      </div>
      ${from ? `<label class="check-line" style="flex-direction:row;align-items:center;gap:8px;margin-top:12px"><input type="checkbox" id="npCopy" checked style="width:auto"> Reprendre les idées de menu et les réglages du ${shortRange(from.plan.start, from.plan.end)}</label>` : ''}
      <label class="check-line" style="flex-direction:row;align-items:center;gap:8px;margin-top:8px"><input type="checkbox" id="npFill" checked style="width:auto"> Répartir les idées tout de suite</label>
      <div class="row2" style="margin-top:16px">
        <button class="btn ghost" data-action="close">Annuler</button>
        <button class="btn primary" data-action="create-period">Créer</button>
      </div>`;
  }

  function viewPlanning() {
    const p = state.plan; const days = dayList(); const st = planStats();
    const available = state.recipes.filter((r) => !p.ideas.some((i) => i.recipeId === r.id));
    const mv = ui.moving && state.plan.slots[ui.moving];
    const types = TYPES.filter((t) => slotKeys().some((k) => mealType(k.split('|')[1]) === t));
    // Nombre de repas où chaque idée est placée (affiché dès qu'un plat est dans le planning)
    const used = {}; let anyDish = false;
    for (const k of slotKeys()) { const sl = p.slots[k]; const key = sl && (sl.recipeId || (sl.label && 'l:' + norm(sl.label))); if (key) { used[key] = (used[key] || 0) + 1; anyDish = true; } }
    const useCount = (i) => anyDish ? `<b class="use ${used[i.recipeId || 'l:' + norm(i.label || '')] ? '' : 'zero'}">×${used[i.recipeId || 'l:' + norm(i.label || '')] || 0}${recipeById(i.recipeId)?.maxMeals ? `/${recipeById(i.recipeId).maxMeals}` : ''}</b>` : '';
    const ideaChip = (i) => `<span class="chip ${i.recipeId ? '' : 'warn'}">${useCount(i)}${i.recipeId ? esc(ideaName(i)) : `<button class="chip-lab" data-action="idea-recipe" data-id="${i.id}" title="Créer la recette">${esc(ideaName(i))} <small>+ recette</small></button>`}<button data-action="rm-idea" data-id="${i.id}" aria-label="Retirer">×</button></span>`;
    return `${periodBar()}
    <section class="card">
      <h2>📆 Période</h2>
      <div class="row2">
        <label>Du<input type="date" data-change="start" value="${p.start}"></label>
        <label>Au<input type="date" data-change="end" value="${p.end}"></label>
      </div>
      <div class="meal-toggles">
        <span class="muted" style="margin:0">Je planifie :</span>
        ${MEALS.map((m) => `<button class="mt ${p.meals[m] ? 'on' : ''}" data-action="toggle-meal" data-m="${m}">${MEAL_LABEL[m]}</button>`).join('')}
      </div>
      <div class="stats">
        <span class="stat"><b>${days.length}</b> jours</span>
        <span class="stat"><b>${st.meals}</b> repas</span>
        <span class="stat" style="color:var(--sim)"><b>${st.sim}</b> Sim</span>
        <span class="stat" style="color:var(--man)"><b>${st.man}</b> Man</span>
        ${st.guests ? `<span class="stat"><b>${st.guests}</b> invités</span>` : ''}
      </div>
      <p class="muted" style="margin-top:10px"><button class="linkbtn danger" data-action="del-period">🗑 Supprimer cette période</button></p>
    </section>

    <section class="card">
      <h2>💡 Idées de menu <span class="count">${p.ideas.length}</span></h2>
      ${TYPES.map((t) => {
        const list = p.ideas.filter((i) => ideaType(i) === t);
        const off = !types.includes(t);
        return `<div class="idea-group ${off ? 'off' : ''}">
          <div class="ig-title">${TYPE_LABEL[t]}${off ? ' <small>(non planifié)</small>' : ''}</div>
          <div class="chips">${list.map(ideaChip).join('') || '<span class="muted" style="margin:0">Aucune idée</span>'}</div>
        </div>`;
      }).join('')}
      <div class="add-row">
        <select id="ideaType" class="type-sel" aria-label="Type de repas"><option value="repas">🍽️ Midi/soir</option><option value="matin">☕ Matin</option><option value="collation">🍎 Collation</option></select>
        <input id="ideaInput" list="recipeList" placeholder="Recette ou idée…" autocomplete="off" autocorrect="off">
        <button class="btn small" data-action="add-idea">Ajouter</button>
      </div>
      <datalist id="recipeList">${available.map((r) => `<option value="${esc(r.name)}">${esc(TYPE_LABEL[r.type || 'repas'])}</option>`).join('')}</datalist>
      ${available.length ? `<details class="quick"><summary>Piocher dans mes recettes (${available.length})</summary>
        ${TYPES.map((t) => { const rs = available.filter((r) => (r.type || 'repas') === t); return rs.length ? `<div class="ig-title">${TYPE_LABEL[t]}</div><div class="chips" style="margin-bottom:8px">
          ${rs.map((r) => `<button class="chip add" data-action="quick-idea" data-id="${r.id}">+ ${r.emoji} ${esc(r.name)}</button>`).join('')}</div>` : ''; }).join('')}
      </details>` : ''}
      <div class="idea-group sides-box ${types.includes('repas') ? '' : 'off'}">
        <div class="ig-title">+ Dessert avec chaque midi / soir</div>
        <div class="chips">${Object.entries(SIDES).map(([x, def]) => `<button class="mt ${p.sides[x] ? 'on' : ''}" data-action="toggle-side-all" data-side="${x}">${def.emoji} ${def.label}</button>`).join('')}</div>
        <p class="muted" style="margin-top:6px">Compté en portions dans la liste (« Yaourts : 24 portions »), sans produit précis. Ajustable repas par repas.</p>
      </div>
      <button class="btn green block" data-action="distribute">✨ Répartir sur la période</button>
    </section>

    ${ui.moving ? `<div class="banner"><span>Touche le créneau où mettre <b>${esc(slotName(mv))}</b> (échange)</span><button data-action="cancel-move">Annuler</button></div>` : ''}

    ${days.map((d) => `
      <div class="day">
        <div class="day-title">${dayLabel(d)}${isNoCook(d) ? ' <small class="nocook">🚫 sans cuisine</small>' : ''}<span class="day-add">${MEALS.filter((m) => !mealsForDay(d).includes(m)).map((m) => `<button data-action="add-meal" data-day="${d}" data-m="${m}" title="Ajouter ce repas à la journée">+ ${MEAL_LABEL[m]}</button>`).join('')}</span></div>
        <div class="slots">${mealsForDay(d).map((m) => slotCard(`${d}|${m}`)).join('') || '<p class="muted">Aucun repas prévu ce jour.</p>'}</div>
      </div>`).join('')}

    <div class="cta-bar"><button class="btn primary block" data-action="gen-list">🛒 Générer la liste de courses</button></div>`;
  }

  function slotCard(k) {
    const s = state.plan.slots[k] || { eaters: { sim: true, man: true }, guests: 0 };
    const meal = k.split('|')[1]; const name = slotName(s); const r = recipeById(s.recipeId);
    const cls = ['slot', meal, name ? '' : 'empty', ui.moving === k ? 'moving' : '', ui.moving && ui.moving !== k ? 'target' : ''].join(' ');
    return `<div class="${cls}" data-slot="${k}" ${name && !ui.moving ? 'draggable="true"' : ''}>
      <div class="slot-head"><span>${MEAL_LABEL[meal]}</span><span class="sh-btns">${name ? `<button class="icon" data-action="move" data-key="${k}" title="Déplacer">⇅</button>` : ''}<button class="icon" data-action="rm-meal" data-key="${k}" title="Retirer ce repas de la journée">×</button></span></div>
      <button class="dish ${name && !r ? 'nor' : ''}" data-action="pick-dish" data-key="${k}">${name ? esc(name) + (r ? '' : ' ⚠️') : '+ Ajouter un plat'}</button>
      ${name && isLeftover(k) ? '<span class="leftover">♻️ Restes · déjà cuisiné</span>' : ''}
      ${name && hasCustom(s) ? `<button class="custom-line" data-action="pick-dish" data-key="${k}">👥 ${esc(['sim', 'man'].filter((e) => Object.keys(s.custom?.[e] || {}).length).map((e) => `${state.profiles[e].name} : ${Object.values(s.custom[e]).join(', ')}`).join(' · '))}</button>` : ''}
      ${mealType(meal) === 'repas' && name ? `<div class="sides">${Object.entries(SIDES).map(([x, def]) => `<button class="side-t ${s[x] || ['sim', 'man'].some((e) => s.eaters[e] && s.dess?.[e]?.[x]) ? 'on' : ''}" data-action="toggle-side" data-key="${k}" data-side="${x}" title="Dessert : ${def.label.toLowerCase()}">${def.emoji} ${def.label}</button>`).join('')}</div>` : ''}
      <div class="eaters">
        ${['sim', 'man'].map((e) => `<button class="eater ${e} ${s.eaters[e] ? 'on' : ''}" data-action="toggle-eater" data-key="${k}" data-e="${e}">${esc(state.profiles[e].name)}</button>`).join('')}
        <span class="guests" title="Invités"><button data-action="guest" data-key="${k}" data-d="-1">−</button><b>${s.guests || 0}</b><button data-action="guest" data-key="${k}" data-d="1">+</button></span>
      </div>
    </div>`;
  }

  // Articles affichés = produits calculés depuis le planning + produits ajoutés à la main
  // Liste de la période : quantités calculées moins ce qu'il y a au placard
  function allItems() {
    const L = state.list; const al = pantryAlloc()[state.curId] || {};
    const calc = (L ? L.items : []).map((raw) => {
      const ov = state.qty[raw.key]; const a = al[raw.key];
      const it = { ...raw, need: raw.total, ded: a ? a.d : 0, pantryId: a?.pantryId, total: Math.max(0, raw.total - (a ? a.d : 0)) };
      it.covered = !ov && it.total <= 0.001;
      it.buy = ov ? { v: ov.v, u: ov.u } : it.covered ? null : autoQty(it);
      const sub = it.from.join(' · ');
      return { ...it, ov, qtyText: ov ? fmtUser(ov.v, ov.u) : it.covered ? '0' : fmtQty(it), qtyPlain: ov ? fmtUser(ov.v, ov.u) : it.covered ? '' : fmtQty(it, false), sub,
        panNote: it.ded > 0 ? `🧺 Besoin ${needText(it)}, dont ${dedText(it, it.ded)} au placard` : '' };
    });
    const extras = state.extras.map((x) => {
      const has = x.v != null && x.v !== '';
      return { key: 'x_' + x.id, id: x.id, name: x.name, rayon: x.rayon, extra: true, v: x.v, u: x.u, buy: has ? { v: +x.v, u: x.u } : null,
        qtyText: has ? fmtUser(x.v, x.u) : '<span class="muted" style="font-size:12px">Qté ?</span>', qtyPlain: has ? fmtUser(x.v, x.u) : '', sub: 'Ajouté à la main' };
    });
    return [...calc, ...extras];
  }

  function qtyEditor(it) {
    const cur = it.extra ? { v: it.v ?? 1, u: it.u || 'pièce' } : (it.ov || autoQty(it));
    return `<div class="qty-edit">
      <input type="number" id="qeV" min="0" step="any" inputmode="decimal" value="${cur.v}">
      <select id="qeU" data-change="qunit" data-key="${it.key}" data-prev="${cur.u}">${UNITS.map((u) => `<option value="${u}" ${u === cur.u ? 'selected' : ''}>${u}</option>`).join('')}</select>
      <button class="btn small primary" data-action="qty-ok" data-key="${it.key}">OK</button>
      ${!it.extra && it.ov ? `<button class="btn small ghost" data-action="qty-auto" data-key="${it.key}" title="Revenir au calcul">↺ Calcul</button>` : `<button class="btn small ghost" data-action="qty-cancel">Annuler</button>`}
      ${!it.extra ? `<div class="qe-hint">Calcul Miam : ${fmtQty(it, false)}</div>` : ''}
    </div>`;
  }

  function viewPantry() {
    const al = pantryAlloc(); const cur = al[state.curId] || {};
    const usedBy = (pa) => Object.values(cur).filter((a) => a.pantryId === pa.id);
    const curItems = state.list?.items || [];
    const usedTxt = (pa) => { const it = curItems.find((i) => cur[i.key]?.pantryId === pa.id); return it ? `${dedText(it, cur[it.key].d)} prévus pour cette période` : ''; };
    const ps = [...state.pantry].sort((a, b) => (b.v > 0) - (a.v > 0) || a.name.localeCompare(b.name, 'fr'));
    return `
    <section class="card">
      <h2>🧺 Placard <span class="count">${state.pantry.filter((x) => x.v > 0).length}</span></h2>
      <p class="muted">Ce que vous avez déjà en réserve. La liste de courses retire automatiquement ces quantités.</p>
      <div class="warnbox" style="margin:10px 0 0"><span>⚠️ Pensez à <b>réduire les quantités</b> au fur et à mesure que vous consommez, sinon la liste sera trop courte.</span></div>
    </section>
    <section class="card">
      <h2>➕ Ajouter au placard</h2>
      <div class="extra-form">
        <input id="paName" class="full" list="ingList" placeholder="Produit (ex. Riz basmati)" autocomplete="off">
        <input id="paQty" type="number" min="0" step="any" inputmode="decimal" placeholder="Qté">
        <select id="paUnit" aria-label="Unité">${UNITS.map((u) => `<option ${u === 'g' ? 'selected' : ''}>${u}</option>`).join('')}</select>
        <button class="btn small primary full" data-action="add-pantry">Ajouter</button>
      </div>
      <datalist id="ingList">${[...new Set([...allIngNames(), ...Object.values(SIDES).map((x) => x.listName)])].map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <p class="muted">Utilise le même nom que dans les recettes pour que la liste s’ajuste. Les produits cochés dans la liste arrivent ici tout seuls.</p>
    </section>
    <section class="card">
      <h2>📦 En réserve</h2>
      ${ps.map((pa) => `<div class="pan-row ${pa.v > 0 ? '' : 'empty'}">
        <span class="n">${esc(pa.name)}${usedTxt(pa) ? `<small class="red">${usedTxt(pa)}</small>` : pa.v > 0 ? '' : '<small>épuisé</small>'}</span>
        <input type="number" min="0" step="any" inputmode="decimal" value="${pa.v}" data-change="pan-v" data-id="${pa.id}" aria-label="Quantité">
        <select data-change="pan-u" data-id="${pa.id}" aria-label="Unité">${UNITS.map((u) => `<option ${u === pa.u ? 'selected' : ''}>${u}</option>`).join('')}</select>
        <button class="rm-x" data-action="rm-pantry" data-id="${pa.id}" aria-label="Retirer">×</button>
      </div>`).join('') || '<p class="muted">Placard vide.</p>'}
      ${ps.some((x) => !(x.v > 0)) ? `<p class="muted"><button class="linkbtn" data-action="clear-pantry-empty">Retirer les produits épuisés</button></p>` : ''}
    </section>`;
  }

  function viewCourses() {
    if (ui.pantry) return periodBar() + pantryButton() + viewPantry();
    const L = state.list; const all = allItems(); const items = all.filter((i) => !i.covered);
    const fromPantry = all.filter((i) => i.ded > 0);
    const stale = L && L.hash !== planHash();
    const done = items.filter((i) => state.checked[i.key]).length;
    const groups = Object.keys(RAYONS).map((rk) => [rk, items.filter((i) => i.rayon === rk).sort((a, b) => a.name.localeCompare(b.name, 'fr'))]).filter(([, a]) => a.length);
    const doneExtras = state.extras.filter((x) => state.checked['x_' + x.id]).length;
    const freq = SEED.frequentExtras.filter((f) => !state.extras.some((x) => norm(x.name) === norm(f.name)));
    const head = L
      ? `<p class="muted">${L.meals} repas · du ${dayLabel(L.start, { weekday: 'short', day: 'numeric', month: 'short' })} au ${dayLabel(L.end, { weekday: 'short', day: 'numeric', month: 'short' })} · ${done}/${items.length} articles pris</p>`
      : `<p class="muted">Liste du planning pas encore générée · ${done}/${items.length} articles pris</p><button class="btn small primary" style="margin-top:8px" data-action="gen-list">Générer depuis le planning</button>`;
    return `${periodBar()}${pantryButton()}
    ${stale ? `<div class="warnbox"><span>Le planning a changé depuis la génération de cette liste.</span><button class="btn small primary" data-action="gen-list">Mettre à jour</button></div>` : ''}
    <section class="card">
      <h2>🛒 Liste de courses</h2>
      ${head}
      <div class="progress"><i style="width:${items.length ? (done / items.length) * 100 : 0}%"></i></div>
      <div class="row2" style="margin-top:12px">
        <button class="btn small ghost" data-action="share-list">📤 Partager / copier</button>
        <button class="btn small ghost" data-action="uncheck-all">↺ Tout décocher</button>
      </div>
      ${doneExtras ? `<p class="muted"><button class="linkbtn" data-action="clear-extras-done">Retirer les ${doneExtras} produit(s) ajouté(s) à la main déjà pris</button></p>` : ''}
    </section>

    <section class="card extra-card ${ui.extraOpen ? 'open' : ''}">
      <button class="collapse-head" data-action="toggle-extra" aria-expanded="${!!ui.extraOpen}">
        <span>➕ Ajouter un produit</span><span class="chev">${ui.extraOpen ? '▴' : '▾'}</span>
      </button>
      ${ui.extraOpen ? `<div class="extra-form">
        <input id="exName" class="full" placeholder="Produit (ex. lessive, lait…)" autocomplete="off">
        <input id="exQty" type="number" min="0" step="any" inputmode="decimal" placeholder="Qté" value="1">
        <select id="exUnit" aria-label="Unité">${UNITS.map((u) => `<option ${u === 'pièce' ? 'selected' : ''}>${u}</option>`).join('')}</select>
        <select id="exRayon" class="full" aria-label="Rayon">${Object.entries(RAYONS).map(([k, l]) => `<option value="${k}" ${k === 'AU' ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn small primary full" data-action="add-extra">Ajouter à la liste</button>
      </div>
      ${freq.length ? `<div class="ig-title" style="margin-top:12px">Produits fréquents</div><div class="chips">${freq.map((f) => `<button class="chip add" data-action="quick-extra" data-name="${esc(f.name)}" data-rayon="${f.rayon}">+ ${esc(f.name)}</button>`).join('')}</div>` : ''}
      <p class="muted">Ces produits restent dans la liste quand tu la régénères.</p>` : ''}
    </section>

    ${groups.map(([rk, its]) => `
      <section class="card">
        <h2>${RAYONS[rk]}${NON_FOOD.includes(rk) ? ' <span class="count" style="background:var(--line);color:var(--muted)">non alimentaire</span>' : ''}</h2>
        ${its.map((it) => `<div class="item-wrap ${ui.editQty === it.key ? 'editing' : ''}"><div class="item ${state.checked[it.key] ? 'done' : ''}">
          <label class="item-main"><input type="checkbox" data-change="check" data-key="${it.key}" ${state.checked[it.key] ? 'checked' : ''}>
          <span class="n">${esc(it.name)}<span class="from ${it.extra ? 'manual' : ''}">${esc(it.sub)}</span>${it.panNote ? `<span class="from pan">${it.panNote}</span>` : ''}</span></label>
          <button class="q ${it.ov ? 'mod' : ''}" data-action="edit-qty" data-key="${it.key}" title="Modifier la quantité">${it.qtyText}<span class="pen">✎</span>${it.ov ? '<small class="modtag">modifié</small>' : it.panNote ? '<small class="modtag buy">à acheter</small>' : ''}</button>
          ${it.extra ? `<button class="rm-x" data-action="rm-extra" data-id="${it.id}" aria-label="Supprimer">×</button>` : ''}
        </div>${ui.editQty === it.key ? qtyEditor(it) : ''}</div>`).join('')}
      </section>`).join('')}
    ${fromPantry.length || (L && L.placard.length) ? `<section class="card"><h2>🧺 À vérifier dans le placard</h2>
      ${fromPantry.length ? `<p class="muted" style="margin-bottom:6px">Ces produits sont pris dans le placard, donc en moins (ou plus du tout) dans la liste. Vérifie qu’ils y sont bien, sinon corrige le placard.</p>
        ${fromPantry.map((it) => { const pa = state.pantry.find((x) => x.id === it.pantryId); return `<div class="check-row"><span>${esc(it.name)}<small>Besoin ${needText(it)} · ${it.covered ? '<b class="ok">rien à acheter ✓</b>' : 'à acheter : <b>' + it.qtyPlain + '</b>'}${pa ? ` · stock ${fmtUser(pa.v, pa.u)}` : ''}</small></span><b class="red">Placard : ${dedText(it, it.ded)}</b></div>`; }).join('')}` : ''}
      ${L && L.placard.length ? `<div class="ig-title" style="margin-top:12px">Épices, sauces & co (sans quantité)</div><div class="chips">${L.placard.map((p) => `<span class="chip add">${esc(p)}</span>`).join('')}</div>` : ''}
      <p class="muted" style="margin-top:10px"><button class="linkbtn" data-action="open-pantry">Ouvrir le placard →</button></p>
    </section>` : ''}
    ${L && L.missing.length ? `<section class="card"><h2>⚠️ Plats sans recette (non comptés)</h2><p class="muted">${L.missing.map(esc).join('<br>')}</p><p class="muted">Crée la recette dans l’onglet Recettes pour qu’ils soient comptés.</p></section>` : ''}
    <p class="muted" style="text-align:center">Quantités calculées selon les besoins de chacun · touche une quantité pour la modifier</p>`;
  }
  function viewAssistant() {
    const sugg = ONLINE ? [
      'Prépare la semaine prochaine avec 6 plats variés et fais la liste',
      'Man ne mange pas là mercredi midi',
      'Remplace les salades de pâtes par du taboulé',
    ] : [
      'Pour la semaine prochaine, remplace les salades de pâtes par du taboulé et mets à jour la liste',
      'Ajoute un invité jeudi soir',
      'Man ne mange pas là mercredi midi',
    ];
    const msg = (m) => `<div class="msg ${m.who}">${m.photo ? '<span class="msg-photo">📷 Photo</span>' : ''}${esc(m.text)}${m.undo && ui.undo?.id === m.undo ? `<button class="linkbtn undo" data-action="ai-undo">↩️ Annuler ces changements</button>` : ''}${m.undone ? '<small class="undone">Changements annulés</small>' : ''}</div>`;
    return `
    ${ONLINE ? '' : '<div class="demo-note">📱 Mode local : l’assistant ne comprend ici que quelques tournures (remplacer un plat, ajouter un invité, absence de Sim ou Man). Connecté, c’est Claude qui répond.</div>'}
    <div class="chat">${state.chat.map(msg).join('')}${ui.thinking ? '<div class="msg bot thinking">Miam réfléchit<span>.</span><span>.</span><span>.</span></div>' : ''}</div>
    ${state.chat.length < 4 ? `<h3>Essaie</h3>
    <div class="chips">${sugg.map((s) => `<button class="chip add" data-action="say" data-text="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    ${ONLINE ? '<p class="muted">📷 Tu peux aussi joindre une photo : une recette, une liste d’idées, un planning fait à la main…</p>' : ''}` : ''}
    <div class="chat-input">
      <div id="chatPhoto" class="chat-photo">${ui.photo ? photoPreview() : ''}</div>
      <div class="chat-row">
        ${ONLINE ? '<button class="photo-btn" data-action="ai-photo" aria-label="Joindre une photo">📷</button><input type="file" id="aiPhoto" accept="image/*" hidden>' : ''}
        <input id="chatInput" placeholder="Demande quelque chose à Miam…" autocomplete="off" ${ui.thinking ? 'disabled' : ''}>
        <button class="btn primary small" data-action="send" ${ui.thinking ? 'disabled' : ''}>Envoyer</button>
      </div>
    </div>`;
  }
  const photoPreview = () => `<img src="${ui.photo.url}" alt=""><span>Photo jointe</span><button data-action="ai-photo-clear" aria-label="Retirer la photo">✕</button>`;

  function viewRecettes() {
    return `
    <button class="btn primary block" style="margin:0 0 12px" data-action="new-recipe">+ Nouvelle recette</button>
    ${state.recipes.map((r) => `
      <section class="card"><button class="recipe" data-action="open-recipe" data-id="${r.id}" style="background:none;padding:0">
        <span class="em">${r.emoji}</span>
        <span><span class="t">${esc(r.name)}</span><br>${(r.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}<span class="tag">${r.ingredients.length} ingrédients</span></span>
      </button></section>`).join('')}`;
  }

  const WD = [[1, 'Lun'], [2, 'Mar'], [3, 'Mer'], [4, 'Jeu'], [5, 'Ven'], [6, 'Sam'], [0, 'Dim']];
  function cookCard() {
    const st = state.settings;
    return `<section class="card">
      <h2>🍳 Cuisine du foyer</h2>
      <div class="ig-title">Jours sans cuisine</div>
      <div class="chips">${WD.map(([n, l]) => `<button class="mt ${st.noCook.includes(n) ? 'on' : ''}" data-action="toggle-nocook" data-wd="${n}">${l}</button>`).join('')}</div>
      <p class="muted">Ces jours-là, la répartition ne met pas de nouvelle recette : seulement des restes cuisinés avant (sinon le repas reste vide).</p>
      <div class="ig-title" style="margin-top:14px">Batch cooking : une recette pour</div>
      <div class="chips">${[1, 2, 3].map((n) => `<button class="mt ${(+st.batch || 1) === n ? 'on' : ''}" data-action="set-batch" data-n="${n}">${n} repas</button>`).join('')}</div>
      <p class="muted">Une même préparation revient sur des repas proches (dans les 2 jours), en alternant deux plats pour varier (A B A B…). Choisissez 1 repas pour ne pas regrouper.</p>
    </section>`;
  }
  function viewProfils() {
    const card = (pid) => {
      const p = state.profiles[pid];
      return `<section class="card">
        <h2 class="who"><i style="background:${p.color}"></i>${pid === 'invite' ? 'Invité (portion standard)' : esc(p.name)}</h2>
        ${pid !== 'invite' ? `<label style="margin-bottom:8px">Nom affiché<input data-change="pname" data-p="${pid}" value="${esc(p.name)}"></label>` : ''}
        <table class="needs"><thead><tr><th>Par repas</th>${MEALS.map((m) => `<th>${MEAL_SHORT[m]}</th>`).join('')}</tr></thead><tbody>
        ${Object.entries(CATS).map(([c, def]) => `<tr><td>${def.emoji} ${def.label}</td>
          ${MEALS.map((m) => `<td><input type="number" min="0" step="5" data-change="need" data-p="${pid}" data-m="${m}" data-c="${c}" value="${p.needs[m][c]}"></td>`).join('')}
        </tr>`).join('')}
        </tbody></table>
        <p class="muted">En grammes${pid === 'invite' ? '' : ' (ml pour l’huile)'}. Les desserts du midi et du soir sont comptés en portions, ci-dessous.</p>
        <div class="dessert-prefs"><b>Desserts pris</b>
          ${['midi', 'soir'].map((m) => `<div class="dp-row"><span>${MEAL_SHORT[m]}</span>${Object.entries(SIDES).map(([side, def]) => `<button class="mt ${wantsDessert(pid, m, side) ? 'on' : ''}" data-action="toggle-dessert" data-p="${pid}" data-m="${m}" data-side="${side}">${def.emoji} ${def.label}</button>`).join('')}</div>`).join('')}
        </div>
        <label style="margin-top:10px">Notes sur les besoins<textarea data-change="pnote" data-p="${pid}" rows="3" placeholder="${pid === 'invite' ? 'ex. portion adulte standard' : 'ex. pas de poisson le soir, féculents complets de préférence, intolérance…'}">${esc(p.notes || '')}</textarea></label>
      </section>`;
    };
    return `${state.settings.prod ? '' : `<div class="demo-note">🧪 Vous êtes sur les <b>données de démo</b>. Quand vous êtes prêts : <button class="linkbtn" data-action="leave-demo">Sortir de la démo →</button></div>`}
      ${card('sim')}${card('man')}${card('invite')}
      ${cookCard()}
      <section class="card">
        <h2>⚙️ Réglages</h2>
        ${ONLINE ? foyerBlock() : '<p class="muted">Mode local : les données restent sur ce téléphone (partage non configuré).</p>'}
        <div class="row2" style="margin-top:12px">
          <button class="btn small ghost" data-action="export">⬇️ Exporter</button>
          <button class="btn small ghost" data-action="import">⬆️ Importer</button>
        </div>
        <input type="file" id="importFile" accept="application/json,.json" hidden>
        <p class="muted">Sauvegarde complète dans un fichier, à garder ou à réimporter.</p>
        <div class="settings-danger">
          ${state.settings.prod ? '' : '<button class="btn small primary block" data-action="leave-demo">🚀 Sortir de la démo (vraies données)</button>'}
          <button class="btn small danger block" data-action="wipe">🗑 Tout effacer (repartir de zéro)</button>
          ${ONLINE ? '<button class="btn small ghost block" data-action="logout">Se déconnecter de ce téléphone</button>' : ''}
        </div>
      </section>`;
  }

  // ---------- feuilles ----------
  function openSheet(kind, arg) { ui.sheet = { kind, arg }; renderSheet(); }
  function closeSheet() { ui.sheet = null; ui.draft = null; $('#sheetBg').classList.add('hidden'); }
  function renderSheet() {
    if (!ui.sheet) return closeSheet();
    const { kind, arg } = ui.sheet;
    $('#sheet').innerHTML = `<div class="grip"></div>` + (kind === 'dish' ? sheetDish(arg) : kind === 'period' ? sheetPeriod() : sheetRecipe());
    $('#sheetBg').classList.remove('hidden');
  }
  function customBlock(k, s, r) {
    const cats = [...new Set(r.ingredients.filter((i) => CATS[i.cat]).map((i) => i.cat))];
    return `<div class="cust-box">
      <h3 style="margin-top:4px">👥 Différences ${esc(state.profiles.sim.name)} / ${esc(state.profiles.man.name)}</h3>
      <p class="muted" style="margin:-4px 0 8px">Remplace un élément pour une seule personne (ex. maquereau au lieu du jambon). Vide = comme la recette.</p>
      ${cats.map((c) => `<div class="cust-row">
        <div class="cust-lab">${CATS[c].emoji} ${CATS[c].label}<small>${esc(r.ingredients.filter((i) => i.cat === c).map((i) => i.name).join(', '))}</small></div>
        <div class="cust-ins">${['sim', 'man'].map((e) => `<label class="cust-in ${e}"><span>${esc(state.profiles[e].name)}</span><input data-change="custom" data-key="${k}" data-e="${e}" data-c="${c}" list="ingList" placeholder="idem" value="${esc(s.custom?.[e]?.[c] || '')}"></label>`).join('')}</div>
      </div>`).join('')}
      <datalist id="ingList">${allIngNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      ${hasCustom(s) ? `<button class="btn ghost block" style="margin-top:6px" data-action="custom-all" data-key="${k}">Appliquer à tous les « ${esc(r.name)} » de la période</button>` : ''}
    </div>
    <h3>🍽️ Changer de plat</h3>`;
  }
  function dessertBlock(k, s) {
    const meal = k.split('|')[1]; const who = ['sim', 'man'].filter((e) => s.eaters[e]);
    return `<div class="cust-box">
      <h3 style="margin-top:4px">🍮 Desserts</h3>
      ${who.map((e) => `<div class="dp-row"><span>${esc(state.profiles[e].name)}</span>${Object.entries(SIDES).map(([side, def]) => `<button class="mt ${takesDessert(s, e, meal, side) ? 'on' : ''}" data-action="toggle-pdessert" data-key="${k}" data-e="${e}" data-side="${side}">${def.emoji} ${def.label}</button>`).join('')}</div>`).join('') || '<p class="muted">Personne à ce repas.</p>'}
      ${s.guests ? `<p class="muted" style="margin:6px 0 0">Invités : ${Object.entries(SIDES).filter(([x]) => s[x]).map(([, d]) => d.label.toLowerCase()).join(' + ') || 'pas de dessert'} (boutons du repas).</p>` : ''}
    </div>`;
  }
  function sheetDish(k) {
    const s = getSlot(k); const ids = new Set(state.plan.ideas.map((i) => i.recipeId).filter(Boolean));
    const t = mealType(k.split('|')[1]); const same = (r) => (r.type || 'repas') === t;
    const opt = (r) => `<button class="pick ${s.recipeId === r.id ? 'cur' : ''}" data-action="set-dish" data-key="${k}" data-id="${r.id}">${r.emoji} ${esc(r.name)}</button>`;
    const freeIdeas = state.plan.ideas.filter((i) => !i.recipeId && ideaType(i) === t);
    return `<div class="sheet-head"><h2>${dayLabel(k.split('|')[0])} · ${k.split('|')[1]}</h2><button class="close" data-action="close">×</button></div>
      ${t === 'repas' && slotName(s) ? dessertBlock(k, s) : ''}
      ${recipeById(s.recipeId) ? customBlock(k, s, recipeById(s.recipeId)) : ''}
      ${t === 'repas' && slotName(s) && !recipeById(s.recipeId) ? '<h3>🍽️ Changer de plat</h3>' : ''}
      <h3>Idées de la période</h3>
      ${freeIdeas.map((i) => `<button class="pick" data-action="set-label" data-key="${k}" data-text="${esc(i.label)}">⚠️ ${esc(i.label)}</button>`).join('')}
      ${state.recipes.filter((r) => ids.has(r.id) && same(r)).map(opt).join('') || (freeIdeas.length ? '' : '<p class="muted">Aucune</p>')}
      <h3>Autres recettes ${TYPE_OF[t]}</h3>${state.recipes.filter((r) => !ids.has(r.id) && same(r)).map(opt).join('') || '<p class="muted">Aucune</p>'}
      <details class="quick"><summary>Autres types de recettes</summary>${state.recipes.filter((r) => !same(r)).map(opt).join('')}</details>
      <h3>Autre chose</h3>
      <div class="add-row" style="margin-top:0"><input id="freeDish" placeholder="Ex. Restaurant, raclette chez Paul…"><button class="btn small" data-action="set-free" data-key="${k}">OK</button></div>
      <button class="btn ghost block" data-action="clear-slot" data-key="${k}">Pas de repas à prévoir</button>`;
  }
  function exampleFor(ing) {
    if (ing.cat === 'placard') return 'À vérifier au placard';
    if (ing.cat === 'fixe') return `${ing.qty} ${ing.unit || ''} par personne`;
    const q = (p, m) => Math.round((state.profiles[p].needs[m][ing.cat] || 0) * (+ing.share || 0) * (+ing.factor || 1));
    const m = ui.draft && ui.draft.type && ui.draft.type !== 'repas' ? ui.draft.type : 'midi';
    return `Ex. ${m} → ${state.profiles.sim.name} ${q('sim', m)} ${ing.unit || 'g'} · ${state.profiles.man.name} ${q('man', m)} ${ing.unit || 'g'}`;
  }
  function sheetRecipe() {
    const r = ui.draft; const isNew = !recipeById(r.id);
    const catOpts = (c) => [...Object.entries(CATS).map(([k, v]) => [k, v.label]), ['fixe', 'Quantité fixe / pers.'], ['placard', 'Placard (sans qté)']]
      .map(([k, l]) => `<option value="${k}" ${c === k ? 'selected' : ''}>${l}</option>`).join('');
    const rayOpts = (v) => Object.entries(RAYONS).filter(([k]) => !NON_FOOD.includes(k)).map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="sheet-head"><h2>${isNew ? 'Nouvelle recette' : 'Recette'}</h2><button class="close" data-action="close">×</button></div>
      <div style="display:flex;gap:8px;margin-bottom:8px">
        <input class="emoji-in" data-draft="emoji" value="${esc(r.emoji)}">
        <input data-draft="name" value="${esc(r.name)}" placeholder="Nom de la recette">
      </div>
      <div class="row2">
        <label>Pour le repas<select data-draft="type">${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}" ${(r.type || 'repas') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Étiquettes<input data-draft="tags" value="${esc((r.tags || []).join(', '))}" placeholder="Rapide, Four…"></label>
      </div>
      ${(r.type || 'repas') === 'repas' ? `<label class="max-meals">Nombre de repas maximum sur une période
        <select data-draft="maxMeals"><option value="">sans limite</option>${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${+r.maxMeals === n ? 'selected' : ''}>${n} repas</option>`).join('')}</select></label>` : ''}

      <h3>Ingrédients</h3>
      <p class="muted" style="margin:-4px 0 8px">La quantité se calcule à partir des besoins de chaque personne : « 100 % des protéines » = toute la part de protéines du repas. Le facteur sert aux équivalences (ex. pommes de terre ×3,5).</p>
      ${r.ingredients.map((ing, i) => {
        const needCat = !!CATS[ing.cat];
        return `<div class="ing-row">
          <input data-ing="${i}" data-f="name" value="${esc(ing.name)}" placeholder="Ingrédient">
          <select data-ing="${i}" data-f="cat">${catOpts(ing.cat)}</select>
          <button class="rm" data-action="rm-ing" data-i="${i}">×</button>
          ${ing.cat === 'placard' ? '' : `<div class="sub2">
            ${needCat
              ? `<label>Part (%)<input type="number" min="0" max="300" step="5" data-ing="${i}" data-f="share" value="${Math.round((+ing.share || 0) * 100)}"></label>
                 <label>Facteur ×<input type="number" min="0" step="0.1" data-ing="${i}" data-f="factor" value="${ing.factor ?? 1}"></label>`
              : `<label>Qté / pers.<input type="number" min="0" step="0.05" data-ing="${i}" data-f="qty" value="${ing.qty ?? 1}"></label>
                 <label>Unité<select data-ing="${i}" data-f="unit">${['pièce', 'botte', 'g', 'ml'].map((u) => `<option ${ing.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>`}
            <label>Rayon<select data-ing="${i}" data-f="rayon">${rayOpts(ing.rayon)}</select></label>
          </div>`}
          <div class="ex">${esc(exampleFor(ing))}</div>
        </div>`;
      }).join('')}
      <button class="btn ghost block" style="margin-top:4px" data-action="add-ing">+ Ingrédient</button>
      <button class="btn primary block" data-action="save-recipe">Enregistrer</button>
      ${isNew ? '' : `<div class="row2"><button class="btn ghost block" data-action="recipe-to-idea">💡 Ajouter aux idées</button><button class="btn danger block" data-action="del-recipe">Supprimer</button></div>`}`;
  }

  // ---------- assistant (démo à règles) ----------
  const STOP = new Set(['les', 'des', 'une', 'par', 'pour', 'avec', 'aux', 'sur', 'dans', 'semaine', 'prochaine', 'plat', 'plats', 'repas']);
  const words = (s) => norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(s|x)$/, ''));
  function findRecipe(text) {
    const tw = words(text); let best = null, score = 0;
    for (const r of state.recipes) { const rw = words(r.name); const sc = tw.filter((w) => rw.includes(w)).length; if (sc > score) { score = sc; best = r; } }
    return best;
  }
  function findSlot(n) {
    const j = JOURS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(n)); if (j < 0) return null;
    const meal = /\b(matin|petit dej\w*)\b/.test(n) ? 'matin' : /\b(collation|gouter)\b/.test(n) ? 'collation' : /\b(soir|diner)\b/.test(n) ? 'soir' : /\b(midi|dejeuner)\b/.test(n) ? 'midi' : null; if (!meal) return null;
    return slotKeys().find((k) => k.endsWith('|' + meal) && parseIso(k.split('|')[0]).getDay() === j) || null;
  }
  function assistant(msg) {
    const n = norm(msg); const wantsList = /\b(liste|course)/.test(n);
    const after = (txt) => { if (wantsList) { generateList(); return txt + ' La liste de courses est à jour ✅'; } return txt + (state.list ? ' Pense à mettre à jour la liste de courses.' : ''); };

    const m = n.match(/remplac\w* (.+?) par (.+?)(?: et | puis |$)/);
    if (m) {
      const from = findRecipe(m[1]); const to = findRecipe(m[2]);
      if (!from) return `Je ne trouve pas de recette qui ressemble à « ${m[1]} ».`;
      const keys = slotKeys().filter((k) => state.plan.slots[k]?.recipeId === from.id);
      if (!keys.length) return `Il n’y a pas de « ${from.name} » sur la période en cours.`;
      const label = cap(m[2].replace(/^(du|de la|des|de l|le|la|les|un|une) /, ''));
      keys.forEach((k) => { const s = state.plan.slots[k]; if (to) { s.recipeId = to.id; s.label = null; } else { s.recipeId = null; s.label = label; } });
      state.plan.ideas.forEach((i) => { if (i.recipeId === from.id) { if (to) i.recipeId = to.id; else { i.recipeId = null; i.label = label; } } });
      state.plan.ideas = state.plan.ideas.filter((i, idx, a) => !i.recipeId || a.findIndex((x) => x.recipeId === i.recipeId) === idx);
      let txt = `C’est fait : ${keys.length} repas « ${from.name} » remplacé${keys.length > 1 ? 's' : ''} par « ${to ? to.name : label} » (${keys.map(shortSlot).join(', ')}).`;
      if (!to) txt += ' Je n’ai pas cette recette, elle ne sera pas comptée dans la liste.';
      return after(txt);
    }
    if (/invite/.test(n)) {
      const k = findSlot(n); if (!k) return 'Pour quel repas ? Par exemple : « ajoute un invité jeudi soir ».';
      const nb = +(n.match(/(\d+) invite/) || [])[1] || (/\bdeux\b/.test(n) ? 2 : 1);
      const s = getSlot(k); const remove = /(enleve|retire|supprime|moins)/.test(n);
      s.guests = Math.max(0, (s.guests || 0) + (remove ? -nb : nb));
      return after(`OK, ${shortSlot(k)} : ${s.guests} invité${s.guests > 1 ? 's' : ''}.`);
    }
    const who = /\bman\b/.test(n) ? 'man' : /\bsim\b/.test(n) ? 'sim' : null;
    if (who) {
      const k = findSlot(n); if (!k) return `Pour quel repas ? Par exemple : « ${cap(who)} ne mange pas là mardi soir ».`;
      const absent = /(ne mange pas|mange pas|absent|pas la|sans)/.test(n);
      getSlot(k).eaters[who] = !absent;
      return after(`Noté : ${state.profiles[who].name} ${absent ? 'ne mange pas' : 'mange'} ${shortSlot(k)}.`);
    }
    return 'Je ne sais pas encore faire ça dans cette maquette 🙂 Essaie : « remplace X par Y », « ajoute un invité jeudi soir » ou « Man ne mange pas là mardi midi ». En V3, Claude comprendra tout le reste.';
  }
  function send(text) {
    text = (text || '').trim();
    if (ONLINE) return askClaude(text);
    if (!text) return;
    if (!state.plan) return toast('Crée d’abord une période dans Planning');
    state.chat.push({ who: 'me', text });
    state.chat.push({ who: 'bot', text: assistant(text) });
    ui.chatBottom = true;
    save(); render();
  }

  // ---------- assistant Claude ----------
  // Photo : réduite sur le téléphone (1568 px max, JPEG) avant l'envoi
  function loadPhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1568 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        const dataUrl = c.toDataURL('image/jpeg', 0.85);
        resolve({ media_type: 'image/jpeg', data: dataUrl.split(',')[1], url: dataUrl });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }
  // Ce que Claude a besoin de savoir de l'appli (compact)
  function aiState() {
    const ingTxt = (i) => i.cat === 'fixe' ? `${i.name} (${i.qty} ${i.unit || ''}/pers.)` : i.cat === 'placard' ? `${i.name} (placard)` : `${i.name} (${i.cat}${+i.share !== 1 ? ' ×' + i.share : ''}${+i.factor !== 1 ? ' f' + i.factor : ''})`;
    const P = state.plan;
    let cur = null;
    if (P) {
      const days = {};
      for (const d of dayList()) {
        days[d] = {};
        for (const m of mealsForDay(d)) {
          const sl = P.slots[d + '|' + m];
          days[d][m] = { plat: sl ? (recipeById(sl.recipeId)?.name || sl.label || null) : null,
            mangent: sl ? ['sim', 'man'].filter((e) => sl.eaters[e]) : ['sim', 'man'], invites: sl?.guests || 0 };
        }
      }
      cur = { debut: P.start, fin: P.end, repas_planifies: P.meals, idees: P.ideas.map((i) => ({ nom: recipeById(i.recipeId)?.name || i.label, type: ideaType(i) })),
        planning: days, liste_generee: !!state.list, produits_ajoutes: state.extras.map((x) => x.name) };
    }
    return {
      profils: Object.fromEntries(Object.entries(state.profiles).map(([id, p]) => [id, { nom: p.name, besoins: p.needs, notes: p.notes || '', desserts: p.desserts || null }])),
      reglages: { jours_sans_cuisine: (state.settings.noCook || []).map((n) => ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][n]), repas_par_recette: state.settings.batch },
      recettes: state.recipes.map((r) => ({ nom: r.name, type: r.type || 'repas', ...(r.maxMeals ? { repas_max_par_periode: r.maxMeals } : {}), ingredients: r.ingredients.map(ingTxt).join(', ') })),
      periodes: sortedPeriods().map((p) => ({ debut: p.plan.start, fin: p.plan.end, en_cours: p.id === state.curId })),
      periode_en_cours: cur,
    };
  }
  async function askClaude(text) {
    if (ui.thinking) return;
    const photo = ui.photo;
    if (!text && !photo) return;
    const history = state.chat.slice(-10).map((m) => ({ who: m.who, text: m.text }));
    state.chat.push({ who: 'me', text: text || 'Lis cette photo', photo: !!photo });
    ui.photo = null; ui.thinking = true; ui.chatBottom = true; save(); render();
    let res;
    try {
      res = await MiamSync.ask({ text, image: photo ? { media_type: photo.media_type, data: photo.data } : null, state: aiState(), history, today: todayIso() });
    } catch (e) { res = { error: e.message || 'Connexion impossible' }; }
    ui.thinking = false;
    if (res.error) {
      state.chat.push({ who: 'bot', text: '⚠️ ' + res.error });
      if (photo) ui.photo = photo; // on garde la photo pour réessayer
    } else {
      const before = clone(toDocs()); const curBefore = state.curId;
      const notes = applyActions(res.actions || []);
      const changed = (res.actions || []).length > 0;
      const id = changed ? uid() : null;
      state.chat.push({ who: 'bot', text: [res.reply, ...notes].filter(Boolean).join('\n'), undo: id });
      if (changed) ui.undo = { id, docs: before, curId: curBefore };
    }
    ui.chatBottom = true; save(); render();
  }
  const recipeByName = (n) => { const k = norm(n || ''); return k ? state.recipes.find((r) => norm(r.name) === k) : null; };
  // Applique les actions renvoyées par Claude ; renvoie les remarques (ce qui n'a pas pu se faire)
  function applyActions(actions) {
    const notes = []; let distributed = false, list = false;
    const inPeriod = (d) => state.plan && d >= state.plan.start && d <= state.plan.end;
    const slotFor = (a) => {
      if (!state.plan) { notes.push('⚠️ Pas de période en cours.'); return null; }
      if (!inPeriod(a.date)) { notes.push(`⚠️ ${a.date} est hors de la période en cours, non modifié.`); return null; }
      if (!mealsForDay(a.date).includes(a.meal)) ((state.plan.dayMeals[a.date] ??= {})[a.meal] = true);
      return a.date + '|' + a.meal;
    };
    for (const a of actions) {
      try {
        switch (a.type) {
          case 'add_recipe': {
            const ex = recipeByName(a.name);
            const r = { id: ex ? ex.id : 'r' + uid(), type: a.recipe_type || 'repas', emoji: a.emoji || '🍽️', name: cap(a.name.trim()), tags: a.tags || [],
              ingredients: (a.ingredients || []).map((i) => {
                const o = { name: cap(i.name), cat: i.cat, share: +i.share || (i.cat === 'fixe' || i.cat === 'placard' ? 1 : 0), factor: +i.factor || 1, rayon: RAYONS[i.rayon] ? i.rayon : 'EP' };
                if (i.cat === 'fixe') { o.qty = +i.qty || 1; o.unit = i.unit || 'pièce'; }
                else if (CATS[i.cat] && ['g', 'ml'].includes(i.unit)) o.unit = i.unit;
                if (i.unit_weight) { o.unitWeight = +i.unit_weight; o.unitLabel = i.unit_label || 'pièces'; }
                if (i.approx) o.approx = +i.approx;
                return o;
              }) };
            if (ex) Object.assign(ex, r); else state.recipes.push(r);
            if (a.add_to_ideas && state.plan && !state.plan.ideas.some((x) => x.recipeId === r.id)) state.plan.ideas.push({ id: uid(), recipeId: r.id, label: null });
            break;
          }
          case 'add_idea': {
            if (!state.plan) { notes.push('⚠️ Pas de période en cours pour les idées.'); break; }
            const r = recipeByName(a.name);
            if (r ? state.plan.ideas.some((x) => x.recipeId === r.id) : state.plan.ideas.some((x) => norm(x.label || '') === norm(a.name))) break;
            state.plan.ideas.push(r ? { id: uid(), recipeId: r.id, label: null } : { id: uid(), recipeId: null, label: cap(a.name), type: a.recipe_type || 'repas' });
            break;
          }
          case 'remove_idea': if (state.plan) state.plan.ideas = state.plan.ideas.filter((x) => norm(recipeById(x.recipeId)?.name || x.label || '') !== norm(a.name)); break;
          case 'set_slot': {
            const k = slotFor(a); if (!k) break; const sl = getSlot(k); const r = recipeByName(a.name);
            sl.recipeId = r ? r.id : null; sl.label = r || !a.name ? null : cap(a.name); sl.custom = {}; ensureSides(k); break;
          }
          case 'set_eater': { const k = slotFor(a); if (k) getSlot(k).eaters[a.person] = !!a.eats; break; }
          case 'set_guests': { const k = slotFor(a); if (k) getSlot(k).guests = Math.max(0, Math.round(+a.guests || 0)); break; }
          case 'add_extra': state.extras.push({ id: uid(), name: cap(a.name), v: a.qty == null ? null : +a.qty, u: a.unit || 'pièce', rayon: RAYONS[a.rayon] ? a.rayon : 'AU' }); break;
          case 'create_period': {
            const ok = /^\d{4}-\d{2}-\d{2}$/.test(a.start) && /^\d{4}-\d{2}-\d{2}$/.test(a.end) && a.start <= a.end && a.end <= iso(addDays(parseIso(a.start), 41));
            if (!ok) { notes.push('⚠️ Dates de période invalides.'); break; }
            const ov = overlapWith(a.start, a.end);
            if (ov) { state.curId = ov.id; notes.push(`ℹ️ Une période existe déjà sur ces dates (${shortRange(ov.plan.start, ov.plan.end)}), je l’ai utilisée.`); break; }
            const np = makePeriod(a.start, a.end); np.plan.ideas = []; state.periods.push(np); state.curId = np.id; break;
          }
          case 'distribute': distributed = true; break;
          case 'generate_list': list = true; break;
        }
      } catch (e) { notes.push('⚠️ Une action n’a pas pu être appliquée.'); }
    }
    if (distributed && state.plan) distribute();
    if (list && state.plan) generateList();
    return notes;
  }

  // ---------- partage ----------
  async function shareList() {
    const L = state.list; const items = allItems().filter((i) => !i.covered);
    if (!items.length) return toast('La liste est vide');
    const lines = [L ? `🛒 Miam — courses du ${dayLabel(L.start, { day: 'numeric', month: 'short' })} au ${dayLabel(L.end, { day: 'numeric', month: 'short' })}` : '🛒 Miam — courses'];
    for (const rk of Object.keys(RAYONS)) {
      const its = items.filter((i) => i.rayon === rk); if (!its.length) continue;
      lines.push('', RAYONS[rk].toUpperCase(), ...its.map((i) => `${state.checked[i.key] ? '✅' : '▫️'} ${i.name}${i.qtyPlain ? ' — ' + i.qtyPlain : ''}`));
    }
    if (L && L.placard.length) lines.push('', 'PLACARDS : ' + L.placard.join(', '));
    const text = lines.join('\n');
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text); toast('📋 Liste copiée');
    } catch (e) { if (e.name !== 'AbortError') toast('Copie impossible ici'); }
  }

  // ---------- toast ----------
  let tt; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2200); }

  // ---------- interactions ----------
  function swap(a, b) {
    if (!a || !b || a === b) return;
    const A = getSlot(a), B = getSlot(b);
    [A.recipeId, B.recipeId] = [B.recipeId, A.recipeId]; [A.label, B.label] = [B.label, A.label];
    [A.custom, B.custom] = [B.custom, A.custom];
    if (mealType(a.split('|')[1]) === mealType(b.split('|')[1])) { [A.laitier, B.laitier] = [B.laitier, A.laitier]; [A.fruit, B.fruit] = [B.fruit, A.fruit]; }
    ui.moving = null; save(); render(); toast('Repas déplacé');
  }
  function addIdea(text, type) {
    text = (text || '').trim(); if (!text) return;
    const r = state.recipes.find((x) => norm(x.name) === norm(text)) || findRecipeExact(text);
    if (r && state.plan.ideas.some((i) => i.recipeId === r.id)) return toast('Déjà dans les idées');
    state.plan.ideas.push(r ? { id: uid(), recipeId: r.id, label: null } : { id: uid(), recipeId: null, label: cap(text), type: type || 'repas' });
    save(); render(); if (!r) toast('Idée ajoutée (sans recette)');
    setTimeout(() => { $('#ideaType') && ($('#ideaType').value = type || 'repas'); $('#ideaInput')?.focus(); }, 0);
  }
  function findRecipeExact(text) { const r = findRecipe(text); return r && words(text).length && words(text).every((w) => words(r.name).includes(w)) ? r : null; }

  document.addEventListener('click', async (e) => {
    if (e.target === $('#sheetBg')) return closeSheet();
    // Mode déplacement : un tap sur un autre créneau = échange
    if (ui.moving && ui.tab === 'planning') {
      const slot = e.target.closest('.slot');
      if (slot && slot.dataset.slot !== ui.moving) { e.preventDefault(); return swap(ui.moving, slot.dataset.slot); }
    }
    const el = e.target.closest('[data-action]'); if (!el) return;
    const d = el.dataset; const k = d.key;
    switch (d.action) {
      case 'tab': if (d.tab !== 'courses' || ui.tab === 'courses') ui.pantry = false; ui.tab = d.tab; ui.moving = null; ui.chatBottom = d.tab === 'assistant'; render(); if (d.tab !== 'assistant') window.scrollTo(0, 0); break;
      case 'add-idea': addIdea($('#ideaInput').value, $('#ideaType').value); break;
      case 'toggle-meal': {
        const on = activeMeals();
        if (on.length === 1 && on[0] === d.m) return toast('Garde au moins un repas');
        state.plan.meals[d.m] = !state.plan.meals[d.m]; ui.moving = null;
        Object.values(state.plan.dayMeals).forEach((o) => delete o[d.m]); // le réglage général s'applique à tous les jours
        save(); render(); break;
      }
      case 'add-extra': {
        const name = $('#exName').value.trim(); if (!name) return toast('Indique le produit');
        const q = $('#exQty').value.trim();
        state.extras.push({ id: uid(), name: cap(name), v: q === '' ? null : +q, u: $('#exUnit').value, rayon: $('#exRayon').value });
        save(); render(); toast('Produit ajouté'); setTimeout(() => $('#exName')?.focus(), 0); break;
      }
      case 'quick-extra': {
        if (state.extras.some((x) => norm(x.name) === norm(d.name))) return toast('Déjà dans la liste');
        state.extras.push({ id: uid(), name: d.name, v: 1, u: 'paquet', rayon: d.rayon }); save(); render(); toast(`${d.name} ajouté`); break;
      }
      case 'toggle-extra': ui.extraOpen = !ui.extraOpen; render(); if (ui.extraOpen) setTimeout(() => $('#exName')?.focus(), 0); break;
      case 'edit-qty': ui.editQty = ui.editQty === k ? null : k; render(); if (ui.editQty) setTimeout(() => { const i = $('#qeV'); i?.focus(); i?.select(); }, 0); break;
      case 'qty-cancel': ui.editQty = null; render(); break;
      case 'qty-auto': delete state.qty[k]; ui.editQty = null; save(); render(); toast('Quantité calculée rétablie'); break;
      case 'qty-ok': {
        const v = +$('#qeV').value; const u = $('#qeU').value;
        if (!(v > 0)) return toast('Indique une quantité');
        if (k.startsWith('x_')) { const x = state.extras.find((e) => 'x_' + e.id === k); if (x) { x.v = v; x.u = u; } }
        else state.qty[k] = { v, u };
        ui.editQty = null; save(); render(); break;
      }
      case 'rm-extra': state.extras = state.extras.filter((x) => x.id !== d.id); delete state.checked['x_' + d.id]; save(); render(); break;
      case 'clear-extras-done': {
        const before = state.extras.length;
        state.extras = state.extras.filter((x) => !state.checked['x_' + x.id]);
        save(); render(); toast(`${before - state.extras.length} produit(s) retiré(s)`); break;
      }
      case 'quick-idea': state.plan.ideas.push({ id: uid(), recipeId: d.id, label: null }); save(); render(); break;
      case 'rm-idea': state.plan.ideas = state.plan.ideas.filter((i) => i.id !== d.id); save(); render(); break;
      case 'distribute': distribute(); break;
      case 'move': ui.moving = ui.moving === k ? null : k; render(); break;
      case 'cancel-move': ui.moving = null; render(); break;
      case 'toggle-eater': { const s = getSlot(k); s.eaters[d.e] = !s.eaters[d.e]; save(); render(); break; }
      case 'guest': { const s = getSlot(k); s.guests = Math.max(0, (s.guests || 0) + +d.d); save(); render(); break; }
      case 'pick-dish': openSheet('dish', k); break;
      case 'set-dish': { const s = getSlot(k); if (s.recipeId !== d.id) s.custom = {}; s.recipeId = d.id; s.label = null; ensureSides(k); save(); closeSheet(); render(); break; }
      case 'toggle-side': {
        const s = getSlot(k); const on = s[d.side] || ['sim', 'man'].some((e) => s.eaters[e] && s.dess?.[e]?.[d.side]);
        s[d.side] = !on; clearDess(s, d.side); save(); render(); break;
      }
      case 'toggle-pdessert': {
        const s = getSlot(k); const meal = k.split('|')[1];
        ((s.dess ??= {})[d.e] ??= {})[d.side] = !takesDessert(s, d.e, meal, d.side);
        save(); render(); renderSheet(); break;
      }
      case 'toggle-side-all': {
        const v = !state.plan.sides[d.side]; state.plan.sides[d.side] = v;
        slotKeys().filter((x) => mealType(x.split('|')[1]) === 'repas').forEach((x) => { const sl = state.plan.slots[x]; if (sl) { sl[d.side] = v; clearDess(sl, d.side); } });
        save(); render(); toast(`${SIDES[d.side].label} ${v ? 'ajouté à' : 'retiré de'} tous les midis / soirs`); break;
      }
      case 'custom-all': {
        const src = getSlot(k); let n = 0;
        slotKeys().forEach((x) => { const t = state.plan.slots[x]; if (x !== k && t && t.recipeId === src.recipeId) { t.custom = clone(src.custom); n++; } });
        save(); render(); renderSheet(); toast(n ? `Appliqué à ${n} autre(s) repas` : 'Pas d’autre repas avec ce plat'); break;
      }
      case 'rm-meal': {
        const [day, m] = k.split('|'); (state.plan.dayMeals[day] ??= {})[m] = false; ui.moving = null;
        save(); render(); toast(`${MEAL_LABEL[m]} retiré du ${dayLabel(day, { weekday: 'long' }).toLowerCase()}`); break;
      }
      case 'add-meal': { (state.plan.dayMeals[d.day] ??= {})[d.m] = true; ensureSides(`${d.day}|${d.m}`); save(); render(); break; }
      case 'set-label': { const s = getSlot(k); s.recipeId = null; s.label = d.text; save(); closeSheet(); render(); break; }
      case 'set-free': { const v = $('#freeDish').value.trim(); if (!v) return; const s = getSlot(k); const r = findRecipeExact(v); s.recipeId = r ? r.id : null; s.label = r ? null : cap(v); s.custom = {}; ensureSides(k); save(); closeSheet(); render(); break; }
      case 'clear-slot': { const s = getSlot(k); s.recipeId = null; s.label = null; s.laitier = false; s.fruit = false; s.custom = {}; save(); closeSheet(); render(); break; }
      case 'gen-list': generateList(); ui.tab = 'courses'; render(); window.scrollTo(0, 0); toast('🛒 Liste générée'); break;
      case 'share-list': shareList(); break;
      case 'uncheck-all': for (const key of Object.keys(state.checked)) if (state.checked[key]) setChecked(key, false); save(); render(); break;
      case 'open-pantry': ui.pantry = true; ui.editQty = null; render(); window.scrollTo(0, 0); break;
      case 'close-pantry': ui.pantry = false; render(); window.scrollTo(0, 0); break;
      case 'add-pantry': {
        const name = $('#paName').value.trim(); const q = +$('#paQty').value; const u = $('#paUnit').value;
        if (!name) return toast('Indique un produit');
        if (!(q > 0)) return toast('Indique une quantité');
        const ex = findPantry(name);
        if (ex) { const add = ex.u === u ? q : convert({}, q, u, ex.u); if (add == null) return toast(`Déjà au placard en ${ex.u} : modifie-le directement`); ex.v = roundQ(+ex.v + add); ex.t = Date.now(); }
        else state.pantry.push({ id: uid(), name: cap(name), v: q, u, tags: {}, t: Date.now() });
        save(); render(); toast(`${cap(name)} ajouté au placard`); setTimeout(() => $('#paName')?.focus(), 0); break;
      }
      case 'rm-pantry': state.pantryDel[d.id] = Date.now(); state.pantry = state.pantry.filter((x) => x.id !== d.id); save(); render(); break;
      case 'clear-pantry-empty': state.pantry.filter((x) => !(x.v > 0)).forEach((x) => { state.pantryDel[x.id] = Date.now(); }); state.pantry = state.pantry.filter((x) => x.v > 0); save(); render(); break;
      case 'say': send(d.text); break;
      case 'ai-photo': $('#aiPhoto').click(); break;
      case 'ai-photo-clear': ui.photo = null; $('#chatPhoto').innerHTML = ''; break;
      case 'ai-undo': {
        if (!ui.undo) break; const chat = state.chat; const u = ui.undo; ui.undo = null;
        replaceState(fromDocs(clone(u.docs), u.curId)); state.chat = chat;
        const m = chat.find((x) => x.undo === u.id); if (m) m.undone = true;
        save(); render(); toast('Changements annulés'); break;
      }
      case 'send': send($('#chatInput').value); break;
      case 'open-recipe': ui.draft = clone(recipeById(d.id)); openSheet('recipe'); break;
      case 'toggle-dessert': {
        const p = state.profiles[d.p]; const v = !wantsDessert(d.p, d.m, d.side);
        p.desserts = { ...(p.desserts || {}) }; p.desserts[d.m] = { ...(p.desserts[d.m] || {}), [d.side]: v };
        save(); render(); toast(`${SIDES[d.side].label} ${v ? 'compté' : 'plus compté'} pour ${p.name} (${MEAL_SHORT[d.m].toLowerCase()})`); break;
      }
      case 'toggle-nocook': { const n = +d.wd; const a = state.settings.noCook; state.settings.noCook = a.includes(n) ? a.filter((x) => x !== n) : [...a, n]; save(); render(); toast('Pris en compte à la prochaine répartition'); break; }
      case 'set-batch': state.settings.batch = +d.n; save(); render(); toast('Pris en compte à la prochaine répartition'); break;
      case 'idea-recipe': {
        const idea = state.plan.ideas.find((i) => i.id === d.id); if (!idea) break;
        const t = idea.type || 'repas';
        ui.draft = { id: 'r' + uid(), type: t, emoji: t === 'matin' ? '☕' : t === 'collation' ? '🍎' : '🍽️', name: idea.label, tags: [], fromIdea: idea.id,
          ingredients: [{ name: '', cat: t === 'repas' ? 'proteine' : 'laitier', share: 1, factor: 1, rayon: t === 'repas' ? 'BP' : 'CF' }] };
        openSheet('recipe'); break;
      }
      case 'new-recipe': ui.draft = { id: 'r' + uid(), type: 'repas', emoji: '🍽️', name: '', tags: [], ingredients: [{ name: '', cat: 'proteine', share: 1, factor: 1, rayon: 'BP' }] }; openSheet('recipe'); break;
      case 'add-ing': ui.draft.ingredients.push({ name: '', cat: 'legume', share: 0.5, factor: 1, rayon: 'FL' }); renderSheet(); break;
      case 'rm-ing': ui.draft.ingredients.splice(+d.i, 1); renderSheet(); break;
      case 'save-recipe': {
        const r = ui.draft; if (!r.name.trim()) return toast('Donne un nom à la recette');
        r.emoji = (r.emoji || '').trim() || '🍽️';
        if (+r.maxMeals > 0 && (r.type || 'repas') === 'repas') r.maxMeals = +r.maxMeals; else delete r.maxMeals;
        r.ingredients = r.ingredients.filter((i) => i.name.trim());
        const fromIdea = r.fromIdea; delete r.fromIdea;
        const idx = state.recipes.findIndex((x) => x.id === r.id);
        if (idx >= 0) state.recipes[idx] = r; else state.recipes.push(r);
        // Créée depuis une idée : l'idée et les repas déjà placés utilisent maintenant la recette
        if (fromIdea && state.plan) {
          const idea = state.plan.ideas.find((i) => i.id === fromIdea);
          if (idea) {
            const label = idea.label; Object.assign(idea, { recipeId: r.id, label: null }); delete idea.type;
            Object.values(state.plan.slots).forEach((sl) => { if (!sl.recipeId && sl.label === label) { sl.recipeId = r.id; sl.label = null; } });
          }
        }
        save(); closeSheet(); render(); toast(fromIdea ? 'Recette créée et reliée à l’idée ✅' : 'Recette enregistrée'); break;
      }
      case 'recipe-to-idea': { if (!state.plan) return toast('Crée d’abord une période'); const r = ui.draft; if (!state.plan.ideas.some((i) => i.recipeId === r.id)) state.plan.ideas.push({ id: uid(), recipeId: r.id, label: null }); save(); closeSheet(); toast('Ajoutée aux idées'); render(); break; }
      case 'del-recipe': {
        if (!confirm('Supprimer cette recette ?')) return;
        const id = ui.draft.id; state.recipes = state.recipes.filter((r) => r.id !== id);
        state.periods.forEach((p) => { p.plan.ideas = p.plan.ideas.filter((i) => i.recipeId !== id); Object.values(p.plan.slots).forEach((s) => { if (s.recipeId === id) s.recipeId = null; }); });
        save(); closeSheet(); render(); break;
      }
      case 'close': closeSheet(); break;
      case 'leave-demo': {
        if (!confirm('Sortir de la démo ? Les périodes, listes, recettes de démo, placard et discussion sont effacés, sur les deux téléphones. Vous gardez les profils actuels (besoins, notes) et la recette du mug cake. Importez d’abord vos vrais besoins si ce n’est pas fait.')) break;
        replaceState(fromDocs({ profiles: clone(state.profiles), recipes: clone(SEED.realRecipes), settings: { ...state.settings, prod: true } }));
        state.chat = [{ who: 'bot', text: 'Bienvenue dans le vrai Miam 🎉 Je suis Claude. Envoie-moi tes recettes (en texte ou en photo), tes idées de plats ou un planning fait à la main, et je remplis l’appli.' }];
        ui.tab = 'planning'; ui.pantry = false; ui.undo = null; save(); render(); toast('C’est parti avec vos vraies données'); break;
      }
      case 'wipe': {
        if (!confirm('Tout effacer : périodes, listes, recettes, placard et discussion ? Les profils (besoins) sont gardés. Pensez à exporter avant si besoin.')) break;
        const prof = state.profiles; replaceState(fromDocs({ profiles: prof, recipes: [] })); state.chat = seedState().chat;
        ui.tab = 'planning'; ui.pantry = false; save(); render(); toast('Tout est effacé'); break;
      }
      case 'export': exportData(); break;
      case 'import': $('#importFile').click(); break;
      case 'logout': if (confirm('Se déconnecter de ce téléphone ?')) { await MiamSync.signOut(); localStorage.removeItem(STORE); localStorage.removeItem('miam-v1-hid'); location.reload(); } break;
      case 'login': return doLogin();
      case 'foyer-join': return foyerAction('join');
      case 'foyer-create': return foyerAction('create');
      case 'copy-code': {
        const h = MiamSync.home; const txt = `Rejoins notre foyer sur Miam : ${location.origin + location.pathname}\nCode : ${h.code}`;
        try { if (navigator.share) await navigator.share({ title: 'Miam', text: txt }); else { await navigator.clipboard.writeText(txt); toast('Invitation copiée'); } } catch (err) {}
        break;
      }
      case 'pick-period': state.curId = d.id; ui.moving = null; ui.editQty = null; save(); render(); break;
      case 'new-period': openSheet('period'); break;
      case 'create-period': {
        const a = $('#npStart').value, b = $('#npEnd').value;
        if (!a || !b) return toast('Indique les deux dates');
        if (b < a) return toast('La fin est avant le début');
        if (b > iso(addDays(parseIso(a), 41))) return toast('6 semaines maximum');
        const ov = overlapWith(a, b); if (ov) return toast(`Chevauche la période du ${shortRange(ov.plan.start, ov.plan.end)}`);
        const from = $('#npCopy')?.checked ? state.periods.find((p) => p.id === state.curId) || sortedPeriods().at(-1) : null;
        const np = makePeriod(a, b, from); state.periods.push(np); state.curId = np.id;
        closeSheet(); ui.tab = ui.tab === 'courses' ? 'courses' : 'planning';
        if ($('#npFill')?.checked !== false && np.plan.ideas.length) distribute(); else { save(); render(); }
        toast(`Période du ${shortRange(a, b)} créée`); break;
      }
      case 'del-period': {
        const cp = state.periods.find((p) => p.id === state.curId); if (!cp) break;
        if (!confirm(`Supprimer la période du ${shortRange(cp.plan.start, cp.plan.end)} ? Son planning et sa liste de courses seront effacés.`)) break;
        state.periods = state.periods.filter((p) => p.id !== cp.id); state.curId = defaultPeriodId(); ui.moving = null;
        for (const pa of state.pantry) for (const t of Object.keys(pa.tags || {})) if (t.startsWith(cp.id + '|')) delete pa.tags[t];
        save(); render(); toast('Période supprimée'); break;
      }
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target; const d = el.dataset;
    if (d.change === 'start' || d.change === 'end') {
      if (!el.value) return;
      const prev = { start: state.plan.start, end: state.plan.end };
      state.plan[d.change] = el.value;
      if (state.plan.end < state.plan.start) state.plan.end = state.plan.start;
      const max = iso(addDays(parseIso(state.plan.start), 41)); if (state.plan.end > max) { state.plan.end = max; toast('6 semaines maximum'); }
      const ov = overlapWith(state.plan.start, state.plan.end, state.curId);
      if (ov) { Object.assign(state.plan, prev); toast(`Chevauche la période du ${shortRange(ov.plan.start, ov.plan.end)}`); }
      save(); render();
    } else if (d.change === 'custom') {
      const sl = getSlot(d.key); sl.custom ??= {}; const c = (sl.custom[d.e] ??= {}); const v = el.value.trim();
      if (v) c[d.c] = cap(v); else delete c[d.c];
      save(); render(); renderSheet();
    } else if (d.change === 'qunit') {
      // Changement d'unité : on convertit la valeur quand c'est possible (g ↔ kg, poids ↔ pièces…)
      const it = allItems().find((i) => i.key === d.key); const inp = $('#qeV');
      const nv = it && inp.value !== '' ? convert(it, +inp.value, d.prev, el.value) : null;
      if (nv != null) inp.value = nv; else { inp.select(); toast(`Indique la quantité en ${el.value}`); }
      d.prev = el.value; el.dataset.prev = el.value;
    } else if (d.change === 'check') {
      setChecked(d.key, el.checked, allItems().find((i) => i.key === d.key)); save(); render();
    } else if (d.change === 'my-name') {
      MiamSync.setMyName(el.value.trim()).then(() => { toast('Prénom enregistré'); render(); }).catch(() => toast('Pas de réseau, réessaie'));
    } else if (d.change === 'pan-v' || d.change === 'pan-u') {
      const pa = state.pantry.find((x) => x.id === d.id); if (!pa) return; pa.t = Date.now();
      if (d.change === 'pan-v') pa.v = Math.max(0, +el.value || 0);
      else { const nv = convert({}, pa.v, pa.u, el.value); if (nv != null) { pa.v = nv; for (const t in pa.tags) pa.tags[t] = convert({}, pa.tags[t], pa.u, el.value); } else pa.tags = {}; pa.u = el.value; }
      save(); render();
    } else if (d.change === 'need') {
      state.profiles[d.p].needs[d.m][d.c] = Math.max(0, +el.value || 0); save(); render(); toast('Besoins mis à jour');
    } else if (d.change === 'pnote') {
      state.profiles[d.p].notes = el.value.trim(); save();
    } else if (d.change === 'pname') {
      state.profiles[d.p].name = el.value.trim() || state.profiles[d.p].name; save(); render();
    } else if (d.draft) {
      ui.draft[d.draft] = d.draft === 'tags' ? el.value.split(',').map((t) => t.trim()).filter(Boolean) : el.value;
      if (d.draft === 'type') renderSheet();
    } else if (d.ing !== undefined) {
      const ing = ui.draft.ingredients[+d.ing]; const f = d.f;
      if (f === 'share') ing.share = (+el.value || 0) / 100;
      else if (f === 'factor' || f === 'qty') ing[f] = +el.value || 0;
      else ing[f] = el.value;
      if (f === 'cat') { if (ing.cat === 'fixe') { ing.qty ??= 1; ing.unit = ['pièce', 'botte', 'g', 'ml'].includes(ing.unit) ? ing.unit : 'pièce'; } else if (CATS[ing.cat] && !['g', 'ml'].includes(ing.unit)) delete ing.unit; }
      renderSheet();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.sheet) return closeSheet();
    if (e.key !== 'Enter') return;
    if (e.target.id === 'ideaInput') { e.preventDefault(); addIdea(e.target.value, $('#ideaType').value); }
    if (e.target.id === 'qeV') { e.preventDefault(); $('[data-action=qty-ok]').click(); return; }
    if (e.target.id === 'paName' || e.target.id === 'paQty') { e.preventDefault(); $('[data-action=add-pantry]').click(); return; }
    if (e.target.id === 'exName' || e.target.id === 'exQty') { e.preventDefault(); $('[data-action=add-extra]').click(); }
    if (e.target.id === 'chatInput') { e.preventDefault(); send(e.target.value); }
  });

  // Glisser-déposer (ordinateur)
  document.addEventListener('dragstart', (e) => { const s = e.target.closest?.('.slot'); if (s) { e.dataTransfer.setData('text/plain', s.dataset.slot); e.dataTransfer.effectAllowed = 'move'; } });
  document.addEventListener('dragover', (e) => { const s = e.target.closest?.('.slot'); if (s) { e.preventDefault(); s.classList.add('drag-over'); } });
  document.addEventListener('dragleave', (e) => { e.target.closest?.('.slot')?.classList.remove('drag-over'); });
  document.addEventListener('drop', (e) => { const s = e.target.closest?.('.slot'); if (s) { e.preventDefault(); swap(e.dataTransfer.getData('text/plain'), s.dataset.slot); } });

  function foyerBlock() {
    const h = MiamSync.home || {}; const me = MiamSync.user;
    return `<div class="foyer">
      <div class="foyer-name">🏠 ${esc(h.name || 'Foyer')}</div>
      <div class="members">${(h.members || []).map((m) => `<span class="chip ${m.user_id === me?.id ? 'cur-side' : 'side'}">${esc(m.display_name || 'Sans prénom')}${m.user_id === me?.id ? ' (moi)' : ''}</span>`).join('')}</div>
      <label style="margin-top:10px">Mon prénom<input data-change="my-name" value="${esc(h.me || '')}" placeholder="ex. Siméon"></label>
      <div class="invite"><span>Code pour rejoindre : <b>${esc(h.code || '—')}</b></span><button class="btn small ghost" data-action="copy-code">📤 Inviter</button></div>
      <p class="muted">Connecté : ${esc(me?.email || '')} · ${SYNC_LABEL[ui.sync] || ''}</p>
    </div>`;
  }

  // ---------- sauvegarde fichier ----------
  function exportData() {
    const blob = new Blob([JSON.stringify({ app: 'miam', version: 1, exportedAt: new Date().toISOString(), docs: toDocs() }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `miam-sauvegarde-${todayIso()}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Sauvegarde téléchargée');
  }
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'aiPhoto') {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { ui.photo = await loadPhoto(f); $('#chatPhoto').innerHTML = photoPreview(); } catch (err) { toast('Photo illisible'); }
      return;
    }
    if (e.target.id !== 'importFile') return;
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'miam' || !j.docs) throw new Error('format');
      if (j.partial) { // fichier partiel : ne remplace que les profils fournis et ajoute / met à jour les recettes
        const P = j.docs.profiles || {}, R = j.docs.recipes || [];
        const what = [Object.keys(P).length && `les besoins de ${Object.values(P).map((p) => p.name).join(' et ')}`, R.length && `${R.length} recette(s)`].filter(Boolean).join(' et ');
        if (!confirm(`Mettre à jour ${what} ? Le reste (périodes, listes, placard) ne change pas.`)) return;
        for (const [id, p] of Object.entries(P)) state.profiles[id] = { ...(state.profiles[id] || {}), ...clone(p) };
        for (const r of R) { const i = state.recipes.findIndex((x) => x.id === r.id); if (i >= 0) state.recipes[i] = clone(r); else state.recipes.push(clone(r)); }
        save(); render(); toast('Import effectué ✅'); return;
      }
      if (!confirm('Remplacer toutes les données actuelles par celles du fichier ? (sur les deux téléphones)')) return;
      replaceState(fromDocs(j.docs)); state.curId = defaultPeriodId(); save(); render(); toast('Données importées ✅');
    } catch (err) { toast('Fichier non reconnu'); }
  });

  // ---------- connexion ----------
  function viewLogin(msg) {
    $('#tabs').innerHTML = ''; $('#subtitle').textContent = 'Planning & courses du foyer';
    $('#view').innerHTML = `<section class="card login">
      <div class="big">🥗</div>
      <h2>Connexion au foyer</h2>
      <p class="muted">Utilisez le compte commun du foyer. Une seule connexion par téléphone, ensuite tout est partagé.</p>
      <label>E-mail<input id="lgEmail" type="email" autocomplete="username" inputmode="email"></label>
      <label>Mot de passe<input id="lgPass" type="password" autocomplete="current-password"></label>
      ${msg ? `<p class="login-err">${esc(msg)}</p>` : ''}
      <button class="btn primary block" data-action="login">Se connecter</button>
    </section>`;
  }
  async function doLogin() {
    const email = $('#lgEmail').value.trim(), pw = $('#lgPass').value;
    if (!email || !pw) return toast('E-mail et mot de passe');
    const btn = $('[data-action=login]'); btn.disabled = true; btn.textContent = 'Connexion…';
    try { await MiamSync.signIn(email, pw); await afterAuth(); }
    catch (err) { viewLogin(/invalid/i.test(err.message) ? 'E-mail ou mot de passe incorrect.' : /confirm/i.test(err.message) ? 'Adresse e-mail pas encore confirmée.' : 'Connexion impossible : ' + err.message); }
  }
  // ---------- foyer ----------
  async function afterAuth() {
    let hh = null;
    try { hh = await MiamSync.loadHousehold(); } catch (e) { return viewLogin('Impossible de joindre le serveur. Vérifie la connexion et réessaie.'); }
    if (!hh) return viewFoyer();
    await startSynced();
  }
  function viewFoyer(msg) {
    $('#tabs').innerHTML = ''; $('#subtitle').textContent = MiamSync.user?.email || '';
    $('#view').innerHTML = `<section class="card login">
      <div class="big">🏠</div>
      <h2>Votre foyer</h2>
      <p class="muted">Les plannings, listes, recettes et le placard appartiennent au foyer : tous ses membres les partagent.</p>
      ${msg ? `<p class="login-err">${esc(msg)}</p>` : ''}
    </section>
    <section class="card">
      <h2>🔑 Rejoindre un foyer</h2>
      <p class="muted">Le code est dans Profils → Réglages, sur le téléphone de l’autre membre.</p>
      <label>Code d’invitation<input id="fjCode" autocomplete="off" autocapitalize="characters" placeholder="ex. 4F7A2C"></label>
      <label>Mon prénom<input id="fjName" autocomplete="given-name" placeholder="ex. Siméon"></label>
      <button class="btn primary block" style="margin-top:12px" data-action="foyer-join">Rejoindre</button>
    </section>
    <section class="card">
      <h2>✨ Créer un foyer</h2>
      <p class="muted">Seulement pour le premier membre. Le foyer démarre avec les données de démo.</p>
      <label>Nom du foyer<input id="fcName" value="Sim & Man"></label>
      <label>Mon prénom<input id="fcMe" autocomplete="given-name"></label>
      <button class="btn ghost block" style="margin-top:12px" data-action="foyer-create">Créer le foyer</button>
    </section>
    <p class="muted" style="text-align:center"><button class="linkbtn" data-action="logout">Changer de compte</button></p>`;
  }
  async function foyerAction(kind) {
    try {
      if (kind === 'join') {
        const code = $('#fjCode').value.trim(); if (!code) return toast('Indique le code');
        await MiamSync.joinHousehold(code, $('#fjName').value.trim());
      } else await MiamSync.createHousehold($('#fcName').value.trim(), $('#fcMe').value.trim());
      await startSynced();
    } catch (e) { viewFoyer(e.message || 'Erreur'); }
  }

  async function startSynced() {
    // Autre foyer que la dernière fois sur ce téléphone : on repart de ses données à lui
    if (localStorage.getItem('miam-v1-hid') !== MiamSync.home.id) { state = fromDocs({}); localStorage.removeItem(STORE); localStorage.setItem('miam-v1-hid', MiamSync.home.id); }
    MiamSync.listen();
    const rows = await MiamSync.pull();
    // Base vide (tout premier lancement) : on part de zéro, sans démo
    if (rows && !Object.keys(rows).length && !state.periods.length) state = fromDocs({ recipes: clone(SEED.realRecipes), settings: { prod: true } });
    if (!state.curId) state.curId = defaultPeriodId();
    booted = true; save(); render();
  }
  async function boot() {
    if (!ONLINE) {
      if (!hadLocal) seedDemo();
      booted = true; render(); return;
    }
    MiamSync.init(CFG, { getDocs: () => toDocs(), apply: applyRemote, merge: mergeDoc, mergeable: (k) => k === 'pantry' || k.startsWith('pc:'), status: setSync });
    const user = await MiamSync.currentUser();
    if (!user) return viewLogin();
    if (hadLocal && localStorage.getItem('miam-v1-hid')) { booted = true; render(); } // affichage immédiat depuis le téléphone, puis mise à jour
    await afterAuth();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target.id === 'lgPass' || e.target.id === 'lgEmail')) { e.preventDefault(); doLogin(); } });

  // Démo : la semaine en cours + la suivante, chacune avec ses courses
  function seedDemo() {
    const m = thisMonday();
    const a = makePeriod(iso(m), iso(addDays(m, 6)));
    const b = makePeriod(iso(addDays(m, 7)), iso(addDays(m, 13)), a);
    a.extras = [{ id: uid(), name: 'Papier toilette', v: 1, u: 'paquet', rayon: 'HY' }, { id: uid(), name: 'Café moulu', v: 2, u: 'paquet', rayon: 'EP' }];
    state.periods.push(a, b);
    state.pantry = [
      { id: uid(), name: 'Riz basmati', v: 1, u: 'kg', tags: {} },
      { id: uid(), name: 'Pâtes complètes', v: 250, u: 'g', tags: {} },
      { id: uid(), name: 'Œufs', v: 6, u: 'pièce', tags: {} },
      { id: uid(), name: 'Yaourts / laitages (desserts)', v: 8, u: 'portion', tags: {} },
      { id: uid(), name: 'Huile d’olive', v: 1, u: 'bouteille', tags: {} },
    ];
    for (const p of [b, a]) { state.curId = p.id; distribute(); }
    // Exemple : endives à la crème, jambon pour Man, maquereau pour Sim
    const k0 = slotKeys().find((x) => x.endsWith('|soir'));
    if (k0) { const s0 = getSlot(k0); s0.recipeId = 'r13'; s0.label = null; s0.custom = { sim: { proteine: 'Filets de maquereau' } }; ensureSides(k0); }
    generateList(); state.curId = defaultPeriodId(); save(); if (booted) render();
  }
  boot();
})();
