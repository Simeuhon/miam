// Synchronisation Miam ⇄ Supabase
// Les données sont découpées en « documents » (profils, recettes, placard, chaque période…).
// Chaque document est une ligne de la table miam_docs. On n'envoie que ce qui a changé,
// et on reçoit en direct (Realtime) ce que l'autre téléphone modifie.
// Les données appartiennent au foyer : tous les comptes membres du foyer les partagent.
window.MiamSync = (() => {
  const SYNCED = 'miam-v1-sync3';
  let sb = null, user = null, home = null, channel = null, timer = null, busy = false, again = false;
  let hooks = {};
  // Dernière version connue du serveur pour chaque document (texte JSON), pour le foyer en cours
  let synced = {};
  const keep = () => home && localStorage.setItem(SYNCED, JSON.stringify({ hid: home.id, docs: synced }));
  function loadSynced() {
    try { const j = JSON.parse(localStorage.getItem(SYNCED)); synced = j && j.hid === home?.id ? j.docs || {} : {}; } catch (e) { synced = {}; }
  }
  const status = (s) => hooks.status && hooks.status(s);

  function init(cfg, h) {
    hooks = h;
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
    window.addEventListener('online', () => { pull(); schedule(0); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && user) { pull(); schedule(0); } });
  }
  async function currentUser() {
    const { data } = await sb.auth.getSession();
    user = data.session?.user || null;
    return user;
  }
  async function signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    user = data.user; return user;
  }
  async function signOut() {
    if (channel) await sb.removeChannel(channel);
    channel = null;
    await sb.auth.signOut();
    user = null; home = null; synced = {}; localStorage.removeItem(SYNCED); localStorage.removeItem(HOME);
  }

  // ---------- foyer ----------
  const HOME = 'miam-v1-home';
  async function loadHousehold() {
    const { data, error } = await sb.from('household_members').select('household_id, display_name, households(id, name, join_code)').eq('user_id', user.id).maybeSingle();
    if (error) { // hors ligne : on reprend le foyer mémorisé sur ce téléphone
      try { const c = JSON.parse(localStorage.getItem(HOME)); if (c && c.uid === user.id) { home = c; loadSynced(); return home; } } catch (e) {}
      throw error;
    }
    home = data ? { uid: user.id, id: data.household_id, name: data.households?.name, code: data.households?.join_code, me: data.display_name } : null;
    if (home) { loadSynced(); await loadMembers(); localStorage.setItem(HOME, JSON.stringify(home)); } else localStorage.removeItem(HOME);
    return home;
  }
  async function loadMembers() {
    const { data } = await sb.from('household_members').select('user_id, display_name').eq('household_id', home.id);
    home.members = data || [];
  }
  const rpcError = (e) => new Error(String(e.message || e).replace(/^.*?:\s*/, ''));
  async function createHousehold(name, display) {
    const { error } = await sb.rpc('create_household', { p_name: name, p_display: display });
    if (error) throw rpcError(error);
    return loadHousehold();
  }
  async function joinHousehold(code, display) {
    const { error } = await sb.rpc('join_household', { p_code: code, p_display: display });
    if (error) throw rpcError(error);
    return loadHousehold();
  }
  async function setMyName(name) {
    const { error } = await sb.from('household_members').update({ display_name: name }).eq('user_id', user.id);
    if (error) throw error;
    home.me = name; await loadMembers(); localStorage.setItem(HOME, JSON.stringify(home));
  }

  // Texte JSON à clés triées : pour comparer deux versions sans tenir compte de l'ordre
  // (indispensable : la base renvoie les clés dans un autre ordre que celui envoyé)
  const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((kk) => [kk, x[kk]])) : x));

  // Un document reçu du serveur.
  // Documents fusionnables (cases cochées, placard) : on fusionne toujours, élément par élément.
  // Autres : on applique, sauf si on a une modification locale pas encore envoyée (elle gagne).
  function receive(key, data) {
    const s = data == null ? undefined : canon(data);
    if (s === synced[key]) return false;
    const docs = hooks.getDocs();
    const local = docs[key] === undefined ? undefined : canon(docs[key]);
    const pending = synced[key] !== undefined && local !== synced[key];
    if (s === undefined) delete synced[key]; else synced[key] = s;
    keep();
    if (data != null && hooks.mergeable(key) && local !== undefined) {
      const merged = hooks.merge(key, docs[key], data);
      if (canon(merged) !== canon(docs[key])) hooks.apply(key, merged);
      if (canon(merged) !== canon(data)) schedule(); // l'autre téléphone doit recevoir notre part
      return true;
    }
    if (!pending) { if (local !== s) hooks.apply(key, data ?? null); }
    else schedule(); // la version locale gagne : on la renvoie
    return true;
  }

  // Tout relire depuis le serveur (démarrage, retour sur l'appli, retour du réseau)
  async function pull() {
    if (!user || !home) return null;
    const { data, error } = await sb.from('miam_docs').select('key,data').eq('household_id', home.id);
    if (error) { status('offline'); return null; }
    const rows = Object.fromEntries(data.map((r) => [r.key, r.data]));
    for (const [k, v] of Object.entries(rows)) receive(k, v);
    for (const k of Object.keys(synced)) if (!(k in rows)) receive(k, null);
    status('ok');
    return rows;
  }

  // Envoi des documents modifiés (regroupé, 600 ms après la dernière modification)
  function schedule(delay = 600) {
    if (!user || !home) return;
    clearTimeout(timer); status('pending');
    timer = setTimeout(push, delay);
  }
  async function push() {
    if (!user || !home) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const docs = hooks.getDocs();
      const up = []; const del = [];
      for (const [k, v] of Object.entries(docs)) { const s = canon(v); if (s !== synced[k]) up.push({ household_id: home.id, key: k, data: v, _s: s }); }
      for (const k of Object.keys(synced)) if (!(k in docs)) del.push(k);
      if (up.length) {
        const { error } = await sb.from('miam_docs').upsert(up.map(({ _s, ...r }) => r), { onConflict: 'household_id,key' });
        if (error) throw error;
        up.forEach((r) => { synced[r.key] = r._s; });
      }
      if (del.length) {
        const { error } = await sb.from('miam_docs').delete().eq('household_id', home.id).in('key', del);
        if (error) throw error;
        del.forEach((k) => delete synced[k]);
      }
      keep(); status('ok');
    } catch (e) {
      console.warn('Miam sync', e); status('offline');
      clearTimeout(timer); timer = setTimeout(push, 15000); // nouvel essai plus tard
    } finally {
      busy = false;
      if (again) { again = false; schedule(0); }
    }
  }

  function listen() {
    if (channel || !user || !home) return;
    channel = sb.channel('miam-' + home.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'miam_docs', filter: 'household_id=eq.' + home.id }, (p) => receive(p.new.key, p.new.data))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'miam_docs', filter: 'household_id=eq.' + home.id }, (p) => receive(p.new.key, p.new.data))
      // Les suppressions ne sont pas filtrables côté serveur : on vérifie le foyer ici
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'miam_docs' }, (p) => { if (p.old?.household_id === home.id && p.old.key) receive(p.old.key, null); })
      .subscribe((s) => { if (s === 'SUBSCRIBED') pull(); });
  }

  // Assistant Claude : appelle la fonction serveur « assistant » (la clé Anthropic reste côté Supabase)
  async function ask(body) {
    const { data, error } = await sb.functions.invoke('assistant', { body });
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch (e) { /* réponse non JSON */ }
      if (/Failed to send|fetch/i.test(msg)) msg = 'Assistant injoignable (pas de réseau, ou fonction pas encore déployée).';
      return { error: msg };
    }
    return data;
  }

  return { init, currentUser, signIn, signOut, pull, schedule, listen, loadHousehold, createHousehold, joinHousehold, setMyName, ask,
    get user() { return user; }, get home() { return home; }, neverSynced: () => !Object.keys(synced).length };
})();
