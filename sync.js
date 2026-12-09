// Synchronisation Miam ⇄ Supabase
// Les données sont découpées en « documents » (profils, recettes, placard, chaque période…).
// Chaque document est une ligne de la table miam_docs. On n'envoie que ce qui a changé,
// et on reçoit en direct (Realtime) ce que l'autre téléphone modifie.
window.MiamSync = (() => {
  const SYNCED = 'miam-v1-sync2';
  let sb = null, user = null, channel = null, timer = null, busy = false, again = false;
  let hooks = {};
  // Dernière version connue du serveur pour chaque document (texte JSON)
  let synced = {};
  try { synced = JSON.parse(localStorage.getItem(SYNCED)) || {}; } catch (e) { synced = {}; }
  const keep = () => localStorage.setItem(SYNCED, JSON.stringify(synced));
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
    user = null; synced = {}; localStorage.removeItem(SYNCED);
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
    if (!user) return null;
    const { data, error } = await sb.from('miam_docs').select('key,data').eq('owner', user.id);
    if (error) { status('offline'); return null; }
    const rows = Object.fromEntries(data.map((r) => [r.key, r.data]));
    for (const [k, v] of Object.entries(rows)) receive(k, v);
    for (const k of Object.keys(synced)) if (!(k in rows)) receive(k, null);
    status('ok');
    return rows;
  }

  // Envoi des documents modifiés (regroupé, 600 ms après la dernière modification)
  function schedule(delay = 600) {
    if (!user) return;
    clearTimeout(timer); status('pending');
    timer = setTimeout(push, delay);
  }
  async function push() {
    if (!user) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const docs = hooks.getDocs();
      const up = []; const del = [];
      for (const [k, v] of Object.entries(docs)) { const s = canon(v); if (s !== synced[k]) up.push({ owner: user.id, key: k, data: v, updated_at: new Date().toISOString(), _s: s }); }
      for (const k of Object.keys(synced)) if (!(k in docs)) del.push(k);
      if (up.length) {
        const { error } = await sb.from('miam_docs').upsert(up.map(({ _s, ...r }) => r), { onConflict: 'owner,key' });
        if (error) throw error;
        up.forEach((r) => { synced[r.key] = r._s; });
      }
      if (del.length) {
        const { error } = await sb.from('miam_docs').delete().eq('owner', user.id).in('key', del);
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
    if (channel || !user) return;
    channel = sb.channel('miam-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'miam_docs', filter: 'owner=eq.' + user.id }, (p) => {
        if (p.eventType === 'DELETE') receive(p.old.key, null);
        else receive(p.new.key, p.new.data);
      })
      .subscribe((s) => { if (s === 'SUBSCRIBED') pull(); });
  }

  return { init, currentUser, signIn, signOut, pull, schedule, listen, get user() { return user; }, neverSynced: () => !Object.keys(synced).length };
})();
