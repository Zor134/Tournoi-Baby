/* Tournoi de babyfoot – gestion locale (aucun serveur, sauvegarde dans le navigateur) */
(function () {
  'use strict';

  const KEY = 'tournoi-babyfoot-v1';
  const BYE = '__bye';
  const DEFAULTS = { threshold: 6, groupSize: 4, qualif: 2, target: 10, final: true, dur: 8, tables: 1 };

  let state = load();

  /* ---------- Sauvegarde ---------- */
  function fresh() {
    return { teams: [], settings: { ...DEFAULTS }, format: null, started: false, groups: [], matches: [], bracket: null, tab: 'equipes' };
  }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        s.settings = { ...DEFAULTS, ...(s.settings || {}) };
        return { ...fresh(), ...s };
      }
    } catch (e) { /* stockage indisponible */ }
    return fresh();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }
  function commit() { save(); render(); }

  /* ---------- Outils ---------- */
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const team = (id) => state.teams.find((t) => t.id === id);
  const teamName = (id) => { const t = team(id); return t ? t.name : '?'; };
  const LETTERS = 'ABCDEFGHIJKLMNOP';

  function addTeam(p1, p2, name) {
    p1 = p1.trim(); p2 = p2.trim(); name = (name || '').trim();
    if (!p1 || !p2) return false;
    state.teams.push({ id: uid(), p1, p2, name: name || `${p1} & ${p2}` });
    return true;
  }

  /* ---------- Résultats ---------- */
  function result(m) {
    // renvoie {winner:'a'|'b', ga, gb} ou null
    if (m.forfeit) {
      const t = state.settings.target;
      return m.forfeit === 'a' ? { winner: 'b', ga: 0, gb: t } : { winner: 'a', ga: t, gb: 0 };
    }
    if (m.sa == null || m.sb == null || m.sa === m.sb) return null;
    return { winner: m.sa > m.sb ? 'a' : 'b', ga: m.sa, gb: m.sb };
  }

  /* ---------- Championnat / poules ---------- */
  function roundRobin(ids) {
    const list = ids.slice();
    if (list.length % 2) list.push(null);
    const n = list.length, rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = list[i], b = list[n - 1 - i];
        if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]);
      }
      rounds.push(pairs);
      list.splice(1, 0, list.pop());
    }
    return rounds;
  }

  function standings(gi) {
    const g = state.groups[gi];
    const rows = {};
    g.teams.forEach((id) => { rows[id] = { id, j: 0, v: 0, d: 0, bp: 0, bc: 0 }; });
    const ms = state.matches.filter((m) => m.g === gi);
    ms.forEach((m) => {
      const r = result(m); if (!r) return;
      const A = rows[m.a], B = rows[m.b];
      A.j++; B.j++; A.bp += r.ga; A.bc += r.gb; B.bp += r.gb; B.bc += r.ga;
      if (r.winner === 'a') { A.v++; B.d++; } else { B.v++; A.d++; }
    });
    const beat = (x, y) => ms.some((m) => { const r = result(m); if (!r) return false; const w = r.winner === 'a' ? m.a : m.b; return w === x && (m.a === y || m.b === y); });
    return Object.values(rows).sort((x, y) =>
      (y.v - x.v) || ((y.bp - y.bc) - (x.bp - x.bc)) || (y.bp - x.bp) ||
      (beat(x.id, y.id) ? -1 : beat(y.id, x.id) ? 1 : 0) || teamName(x.id).localeCompare(teamName(y.id)));
  }
  const groupDone = (gi) => state.matches.filter((m) => m.g === gi).every((m) => result(m));
  const allGroupsDone = () => state.groups.length > 0 && state.groups.every((_, gi) => groupDone(gi));

  function makeGroups(ids, random = true) {
    const k = Math.max(2, Math.round(ids.length / state.settings.groupSize));
    const groups = Array.from({ length: k }, (_, i) => ({ name: 'Poule ' + LETTERS[i], teams: [] }));
    (random ? shuffle(ids) : ids).forEach((id, i) => groups[i % k].teams.push(id));
    return groups;
  }

  /* ---------- Arbre ---------- */
  function seedPositions(P) {
    let arr = [1, 2];
    while (arr.length < P) { const L = arr.length * 2 + 1; arr = arr.flatMap((s) => [s, L - s]); }
    return arr;
  }
  // seeds : [{key, group}] dans l'ordre de tête de série. Renvoie les paires du 1er tour.
  function buildFirstRound(seeds) {
    let P = 2; while (P < seeds.length) P *= 2;
    const pos = seedPositions(P);
    const slots = pos.map((p) => (p <= seeds.length ? seeds[p - 1] : { key: BYE, group: -1 }));
    const pairs = [];
    for (let i = 0; i < P; i += 2) pairs.push([slots[i], slots[i + 1]]);
    // éviter deux équipes de la même poule dès le 1er tour
    for (let i = 0; i < pairs.length; i++) {
      const [x, y] = pairs[i];
      if (x.group < 0 || x.group !== y.group) continue;
      for (let j = 0; j < pairs.length; j++) {
        if (j === i) continue;
        const [u, w] = pairs[j];
        if (w.key !== BYE && w.group !== x.group && u.group !== y.group) { pairs[i][1] = w; pairs[j][1] = y; break; }
      }
    }
    return pairs;
  }
  function seedsFromGroups(pick, groups = state.groups) {
    const q = Math.min(state.settings.qualif, ...groups.map((g) => g.teams.length));
    const seeds = [];
    for (let r = 0; r < q; r++) {
      const order = groups.map((_, gi) => gi);
      if (r % 2) order.reverse();
      order.forEach((gi) => seeds.push({ key: pick(gi, r), group: gi }));
    }
    return seeds;
  }
  function newBracket(firstRound) {
    const rounds = [];
    let n = firstRound.length;
    rounds.push(firstRound.map(([a, b]) => ({ a: a.key, b: b.key, sa: null, sb: null, forfeit: null })));
    while (n > 1) { n /= 2; rounds.push(Array.from({ length: n }, () => ({ sa: null, sb: null, forfeit: null }))); }
    return { rounds };
  }
  function participants(br, r, i) {
    if (r === 0) return { a: br.rounds[0][i].a, b: br.rounds[0][i].b };
    return { a: winnerOf(br, r - 1, 2 * i), b: winnerOf(br, r - 1, 2 * i + 1) };
  }
  function winnerOf(br, r, i) {
    const { a, b } = participants(br, r, i);
    if (a === BYE && b === BYE) return BYE;
    if (b === BYE) return a;
    if (a === BYE) return b;
    if (!a || !b) return undefined;
    const res = result(br.rounds[r][i]);
    return res ? (res.winner === 'a' ? a : b) : undefined;
  }
  function clearDownstream(br, r, i) {
    for (let rr = r + 1, ii = i >> 1; rr < br.rounds.length; rr++, ii >>= 1) {
      Object.assign(br.rounds[rr][ii], { sa: null, sb: null, forfeit: null });
    }
  }
  function roundName(r, total) {
    const left = total - r;
    return left === 1 ? 'Finale' : left === 2 ? 'Demi-finales' : left === 3 ? 'Quarts de finale' : left === 4 ? '8es de finale' : `Tour ${r + 1}`;
  }
  function champion() {
    if (state.bracket) {
      const br = state.bracket, last = br.rounds.length - 1;
      const w = winnerOf(br, last, 0);
      return w && w !== BYE ? w : null;
    }
    if (state.format === 'rr' && state.started && !state.settings.final && allGroupsDone()) return standings(0)[0].id;
    return null;
  }

  /* ---------- Rendu ---------- */
  function render() {
    // onglets
    document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
    document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== 'tab-' + state.tab; });
    renderStatus(); renderTeams(); renderFormat(); renderMatches(); renderBracket();
  }

  function renderStatus() {
    const n = state.teams.length;
    let s = `${n} équipe${n > 1 ? 's' : ''}`;
    if (state.started) s += state.format === 'rr' ? ' · Championnat' : ` · ${state.groups.length} poules`;
    const c = champion();
    if (c) s += ` · Vainqueur : ${teamName(c)}`;
    $('#status').textContent = s;
  }

  function renderTeams() {
    $('#team-count').textContent = state.teams.length;
    $('#lock-msg').hidden = !state.started;
    ['#team-form button', '#bulk-add', '#draw', '#clear-teams'].forEach((s) => { $(s).disabled = state.started; });
    const list = $('#team-list');
    if (!state.teams.length) { list.innerHTML = '<li class="empty" style="grid-column:1/-1">Aucune équipe pour l\'instant.</li>'; return; }
    list.innerHTML = state.teams.map((t) => `
      <li>
        <div class="tinfo"><div class="tname">${esc(t.name)}</div><div class="tplayers">${esc(t.p1)} · ${esc(t.p2)}</div></div>
        ${state.started ? '' : `<button class="icon-btn" type="button" data-del="${t.id}" aria-label="Supprimer ${esc(t.name)}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>
        </button>`}
      </li>`).join('');
  }

  function recommended() { return state.teams.length <= state.settings.threshold ? 'rr' : 'groups'; }

  function renderFormat() {
    const n = state.teams.length, s = state.settings, reco = recommended();
    const fmt = state.format || reco;
    document.querySelectorAll('input[name=fmt]').forEach((r) => { r.checked = r.value === fmt; r.disabled = state.started; });
    $('#s-threshold').value = s.threshold; $('#s-groupsize').value = s.groupSize; $('#s-qualif').value = s.qualif; $('#s-target').value = s.target; $('#s-final').checked = s.final; $('#s-dur').value = s.dur; $('#s-tables').value = s.tables;
    ['#s-threshold', '#s-groupsize', '#s-qualif', '#s-target', '#s-final', '#s-dur', '#s-tables'].forEach((id) => { $(id).disabled = state.started; });
    let txt;
    if (n < 2) txt = 'Ajoute au moins 2 équipes pour lancer le tournoi.';
    else if (reco === 'rr') txt = `Avec ${n} équipes, conseil : <strong>championnat</strong> (${n * (n - 1) / 2} matchs, chaque équipe en joue ${n - 1}).`;
    else {
      const k = Math.max(2, Math.round(n / s.groupSize));
      txt = `Avec ${n} équipes, conseil : <strong>poules + arbre final</strong> (${k} poules d'environ ${Math.round(n / k)} équipes, ${Math.min(s.qualif, Math.floor(n / k))} qualifiées par poule).`;
    }
    $('#format-reco').innerHTML = txt;
    $('#start').disabled = state.started || n < 2;
    $('#start-msg').textContent = state.started ? 'Tournoi en cours. Va dans l\'onglet « Matchs ».' : '';
    renderPreview(fmt);
  }

  /* ---------- Aperçu avant lancement ---------- */
  function planFormat(fmt) {
    const ids = state.teams.map((t) => t.id), n = ids.length, s = state.settings;
    if (n < 2) return null;
    let groups, groupM, koM, perMin, perMax, qualifiers;
    if (fmt === 'rr') {
      groups = [{ name: 'Championnat', teams: ids }];
      groupM = n * (n - 1) / 2; koM = s.final ? 1 : 0;
      perMin = n - 1; perMax = n - 1 + koM; qualifiers = s.final ? 2 : 0;
    } else {
      if (n < 6) return { impossible: true };
      groups = makeGroups(ids, false);
      const sizes = groups.map((g) => g.teams.length);
      groupM = sizes.reduce((a, x) => a + x * (x - 1) / 2, 0);
      qualifiers = groups.length * Math.min(s.qualif, Math.min(...sizes));
      koM = qualifiers - 1;
      let P = 2; while (P < qualifiers) P *= 2;
      perMin = Math.min(...sizes) - 1; perMax = Math.max(...sizes) - 1 + Math.log2(P);
    }
    const total = groupM + koM;
    const minutes = Math.ceil(total / s.tables) * s.dur;
    const endMin = 10 * 60 + minutes;
    const end = `${Math.floor(endMin / 60)}h${String(endMin % 60).padStart(2, '0')}`;
    return { groups, groupM, koM, total, perMin, perMax, qualifiers, minutes, end };
  }

  function renderPreview(fmt) {
    const box = $('#format-preview');
    if (state.started) { box.innerHTML = ''; return; }
    if (state.teams.length < 2) { box.innerHTML = '<div class="card"><h2>Aperçu du tournoi</h2><p class="empty">Inscris au moins 2 équipes pour voir l\'aperçu.</p></div>'; return; }
    const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
    const row = (f, title) => {
      const p = planFormat(f);
      if (p.impossible) return `<tr class="${f === fmt ? 'sel' : ''}"><td class="tn"><strong>${title}</strong></td><td colspan="4">Il faut au moins 6 équipes</td></tr>`;
      return `<tr class="${f === fmt ? 'sel' : ''}"><td class="tn"><strong>${title}</strong></td>
        <td><strong>${p.total}</strong> <span class="sub">(${p.groupM}${p.koM ? ' + ' + p.koM + ' en finale' : ''})</span></td>
        <td>${p.perMin === p.perMax ? p.perMin : p.perMin + ' à ' + p.perMax}</td><td>${dur(p.minutes)}</td><td><strong>≈ ${p.end}</strong></td></tr>`;
    };
    const s = state.settings;
    let html = `<div class="card"><h2>Comparaison des formats</h2>
      <p class="hint">Estimation avec des matchs de ${s.dur} min sur ${s.tables} babyfoot${s.tables > 1 ? 's' : ''}, début à 10h00. Change les réglages au-dessus pour voir l'effet.</p>
      <div class="table-scroll"><table class="compare"><thead><tr><th class="tn">Format</th><th>Matchs au total</th><th>Matchs par équipe</th><th>Durée</th><th>Fin estimée</th></tr></thead>
      <tbody>${row('rr', 'Championnat')}${row('groups', 'Poules + arbre')}</tbody></table></div></div>`;
    const p = planFormat(fmt);
    if (p && !p.impossible) {
      html += `<div class="card"><h2>Aperçu : ${fmt === 'rr' ? 'championnat' : 'poules + arbre final'}</h2>`;
      if (fmt === 'rr') {
        const rounds = roundRobin(p.groups[0].teams);
        html += `<p class="hint">${rounds.length} tours de matchs. Ordre définitif tiré au sort au lancement.</p>
          <div class="sched">${rounds.map((pairs, r) => `<div class="sched-col"><div class="round-title">Tour ${r + 1}</div>${pairs.map(([a, b]) => `<div class="mini">${esc(teamName(a))} <span>vs</span> ${esc(teamName(b))}</div>`).join('')}</div>`).join('')}</div>`;
      } else {
        html += `<p class="hint">Répartition indicative : les poules seront tirées au sort au lancement. ${p.qualifiers} équipes qualifiées pour l'arbre.</p>
          <div class="pgroups">${p.groups.map((g) => `<div class="pgroup"><div class="round-title">${esc(g.name)} · ${g.teams.length * (g.teams.length - 1) / 2} matchs</div>${g.teams.map((id) => `<div class="mini">${esc(teamName(id))}</div>`).join('')}</div>`).join('')}</div>`;
      }
      if (p.koM) html += `<h3>Arbre final</h3>${bracketHTML(previewBracket(fmt, p.groups), false)}`;
      html += '</div>';
    }
    box.innerHTML = html;
  }

  function matchHTML(m) {
    const r = result(m), A = esc(teamName(m.a)), B = esc(teamName(m.b));
    const ca = r ? (r.winner === 'a' ? 'win' : 'lose') : '', cb = r ? (r.winner === 'b' ? 'win' : 'lose') : '';
    const mid = r
      ? `<div class="score"><strong>${r.ga}</strong> – <strong>${r.gb}</strong></div>`
      : `<div class="score"><input type="number" min="0" inputmode="numeric" aria-label="Buts ${A}" data-sa="${m.id}" value="${m.sa ?? ''}"> – <input type="number" min="0" inputmode="numeric" aria-label="Buts ${B}" data-sb="${m.id}" value="${m.sb ?? ''}"></div>`;
    const actions = r
      ? `${m.forfeit ? '<span class="tag">FORFAIT</span>' : ''}<button class="btn small ghost" type="button" data-edit="${m.id}">Modifier</button>`
      : `<button class="btn small primary" type="button" data-ok="${m.id}">Valider</button>
         <button class="btn small ghost" type="button" data-ff="${m.id}:a">Forfait ${A}</button>
         <button class="btn small ghost" type="button" data-ff="${m.id}:b">Forfait ${B}</button>`;
    return `<div class="match ${r ? 'done' : ''}">
      <div class="ta tname ${ca}">${A}</div>${mid}<div class="tb tname ${cb}">${B}</div>
      <div class="actions">${actions}</div></div>`;
  }

  function renderMatches() {
    const v = $('#matches-view');
    if (!state.started) { v.innerHTML = '<div class="card"><p class="empty">Le tournoi n\'est pas encore lancé. Choisis le format dans l\'onglet « Format ».</p></div>'; return; }
    const q = state.format === 'groups' ? state.settings.qualif : (state.settings.final ? 2 : 1);
    let html = '';
    const c = champion();
    if (c) { const t = team(c); html += `<div class="champion"><div class="lbl">Vainqueur du tournoi</div><div class="who">${esc(t.name)}</div><div class="pl">${esc(t.p1)} & ${esc(t.p2)} remportent le titre intra custom !</div></div>`; }
    html += '<div class="group-wrap">';
    state.groups.forEach((g, gi) => {
      const rows = standings(gi);
      const ms = state.matches.filter((m) => m.g === gi);
      const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
      html += `<div class="card"><h2>${esc(g.name)}</h2>
        <table><thead><tr><th>#</th><th class="tn">Équipe</th><th>J</th><th>V</th><th>D</th><th>BP</th><th>BC</th><th>Diff</th></tr></thead><tbody>
        ${rows.map((x, i) => `<tr class="${i < q ? 'q' : ''}"><td>${i + 1}</td><td class="tn">${esc(teamName(x.id))}</td><td>${x.j}</td><td><strong>${x.v}</strong></td><td>${x.d}</td><td>${x.bp}</td><td>${x.bc}</td><td>${x.bp - x.bc > 0 ? '+' : ''}${x.bp - x.bc}</td></tr>`).join('')}
        </tbody></table>
        <p class="hint">En vert : ${state.format === 'groups' ? 'qualifiées pour l\'arbre final' : (state.settings.final ? 'qualifiées pour la finale' : 'en tête')}.</p>
        <div class="matches">${rounds.map((r) => `<div class="round-title">Tour ${r + 1}</div>` + ms.filter((m) => m.round === r).map(matchHTML).join('')).join('')}</div>
      </div>`;
    });
    html += '</div>';
    const needsBracket = state.format === 'groups' || state.settings.final;
    if (needsBracket && !state.bracket) {
      const done = allGroupsDone();
      html += `<div class="card"><div class="row between"><div><h2>Phase finale</h2><p class="hint">${done ? 'Tous les matchs sont joués : tu peux générer l\'arbre.' : 'L\'arbre pourra être généré quand tous les matchs ci-dessus seront terminés.'}</p></div>
        <button class="btn primary" type="button" id="make-bracket" ${done ? '' : 'disabled'}>Générer l'arbre final</button></div></div>`;
    }
    v.innerHTML = html;
  }

  function previewBracket(fmt = state.format, groups = state.groups) {
    // aperçu avec des étiquettes « 1er Poule A », etc.
    if (fmt === 'rr') return newBracket([[{ key: 'ph:1er du championnat' }, { key: 'ph:2e du championnat' }]]);
    const seeds = seedsFromGroups((gi, r) => `ph:${r + 1}${r ? 'e' : 'er'} ${groups[gi].name}`, groups);
    return newBracket(buildFirstRound(seeds));
  }

  function renderBracket() {
    const v = $('#bracket-view');
    if (!state.started) { v.innerHTML = '<div class="card"><p class="empty">Lance le tournoi pour voir l\'arbre.</p></div>'; return; }
    if (state.format === 'rr' && !state.settings.final) { v.innerHTML = '<div class="card"><p class="empty">Format championnat sans finale : le classement de l\'onglet « Matchs » désigne le vainqueur.</p></div>'; return; }
    const live = !!state.bracket;
    const c = champion();
    const head = live
      ? (c ? `<div class="champion"><div class="lbl">Vainqueur du tournoi</div><div class="who">${esc(teamName(c))}</div><div class="pl">Titre intra custom remporté !</div></div>` : '')
      : '<div class="card"><p class="hint">Aperçu de l\'arbre : les équipes y seront placées automatiquement à la fin des ' + (state.format === 'rr' ? 'matchs du championnat' : 'poules') + '. Deux équipes d\'une même poule ne se croisent pas au premier tour.</p></div>';
    v.innerHTML = `${head}<div class="card"><h2>Arbre final</h2>${bracketHTML(state.bracket || previewBracket(), live)}</div>`;
  }

  function bracketHTML(br, live) {
    const W = 250, GAP = 60, H = 120, S = H + 22, TOP = 30;
    const R = br.rounds.length, n0 = br.rounds[0].length;
    const width = R * W + (R - 1) * GAP, height = TOP + n0 * S;
    const yc = (r, i) => TOP + (i + 0.5) * S * Math.pow(2, r);
    const label = (k) => (k === BYE ? 'Exempt' : !k ? 'À déterminer' : k.startsWith('ph:') ? k.slice(3) : teamName(k));
    let html = '', lines = '';
    for (let r = 0; r < R; r++) {
      const x = r * (W + GAP);
      html += `<div class="bcol-title" style="left:${x}px">${roundName(r, R)}</div>`;
      br.rounds[r].forEach((m, i) => {
        const { a, b } = participants(br, r, i);
        const res = live ? result(m) : null;
        const isBye = a === BYE || b === BYE;
        const ready = live && a && b && !isBye && a !== BYE;
        const wk = live ? winnerOf(br, r, i) : undefined;
        const slot = (k, side) => {
          const cls = !k || k.startsWith?.('ph:') || k === BYE ? 'tbd' : wk ? (wk === k ? 'win' : 'lose') : '';
          let sc = '';
          if (res) sc = `<span class="sc">${side === 'a' ? res.ga : res.gb}</span>`;
          else if (ready) sc = `<input type="number" min="0" inputmode="numeric" aria-label="Buts ${esc(label(k))}" data-b${side}="${r}:${i}" value="${m['s' + side] ?? ''}">`;
          return `<div class="bslot ${cls}"><span class="n">${esc(label(k))}</span>${sc}</div>`;
        };
        let foot;
        if (!live) foot = '<span class="hint">Aperçu</span>';
        else if (isBye) foot = '<span class="hint">Qualifié d\'office</span>';
        else if (res) foot = `${m.forfeit ? '<span class="tag">FORFAIT</span>' : ''}<button class="btn ghost" type="button" data-bedit="${r}:${i}">Modifier</button>`;
        else if (ready) foot = `<button class="btn primary" type="button" data-bok="${r}:${i}">Valider</button><button class="btn ghost" type="button" data-bff="${r}:${i}:a" aria-label="Forfait ${esc(label(a))}">Forfait ↑</button><button class="btn ghost" type="button" data-bff="${r}:${i}:b" aria-label="Forfait ${esc(label(b))}">Forfait ↓</button>`;
        else foot = '<span class="hint">En attente</span>';
        const y = yc(r, i) - H / 2;
        html += `<div class="bmatch ${res ? 'done' : ''}" style="left:${x}px;top:${y}px;height:${H}px">${slot(a, 'a')}${slot(b, 'b')}<div class="bfoot">${foot}</div></div>`;
        if (r < R - 1) {
          const x1 = x + W, xm = x + W + GAP / 2, x2 = x + W + GAP, y1 = yc(r, i), y2 = yc(r + 1, i >> 1);
          lines += `<path d="M${x1} ${y1} H${xm} V${y2} H${x2}" />`;
        }
      });
    }
    return `<div class="bracket-scroll"><div class="bracket" style="width:${width}px;height:${height}px">
      <svg class="lines" width="${width}" height="${height}" aria-hidden="true"><g fill="none" stroke="#3B5072" stroke-width="2">${lines}</g></svg>${html}</div></div>`;
  }

  /* ---------- Actions ---------- */
  function startTournament() {
    const ids = state.teams.map((t) => t.id);
    const fmt = document.querySelector('input[name=fmt]:checked')?.value || recommended();
    if (fmt === 'groups' && ids.length < 6) { $('#start-msg').textContent = 'Il faut au moins 6 équipes pour faire des poules (2 poules de 3).'; return; }
    state.format = fmt;
    state.groups = fmt === 'rr' ? [{ name: 'Championnat', teams: shuffle(ids) }] : makeGroups(ids);
    state.matches = [];
    state.groups.forEach((g, gi) => roundRobin(g.teams).forEach((pairs, r) => pairs.forEach(([a, b]) => state.matches.push({ id: uid(), g: gi, round: r, a, b, sa: null, sb: null, forfeit: null }))));
    state.bracket = null; state.started = true; state.tab = 'matchs';
    commit();
  }

  function makeBracketNow() {
    if (!allGroupsDone()) return;
    if (state.format === 'rr') {
      const st = standings(0);
      state.bracket = newBracket([[{ key: st[0].id, group: -1 }, { key: st[1].id, group: -1 }]]);
    } else {
      const tables = state.groups.map((_, gi) => standings(gi));
      state.bracket = newBracket(buildFirstRound(seedsFromGroups((gi, r) => tables[gi][r].id)));
    }
    state.tab = 'arbre';
    commit();
  }

  const num = (v) => (v === '' || v == null ? null : Math.max(0, parseInt(v, 10)));

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-tab]');
    if (!t) return;
    const d = t.dataset;
    if (d.tab) { state.tab = d.tab; commit(); return; }
    if (d.del) { state.teams = state.teams.filter((x) => x.id !== d.del); commit(); return; }
    if (d.ok) {
      const m = state.matches.find((x) => x.id === d.ok);
      const sa = num($(`[data-sa="${d.ok}"]`).value), sb = num($(`[data-sb="${d.ok}"]`).value);
      if (sa == null || sb == null) { alertMsg('Entre le score des deux équipes.'); return; }
      if (sa === sb) { alertMsg('Pas de match nul au babyfoot : il faut un vainqueur.'); return; }
      Object.assign(m, { sa, sb, forfeit: null }); commit(); return;
    }
    if (d.ff) { const [id, side] = d.ff.split(':'); Object.assign(state.matches.find((x) => x.id === id), { forfeit: side }); commit(); return; }
    if (d.edit) {
      if (state.bracket && !confirm('Modifier ce résultat supprimera l\'arbre final déjà généré. Continuer ?')) return;
      state.bracket = null;
      const m = state.matches.find((x) => x.id === d.edit);
      const keepA = m.forfeit ? null : m.sa, keepB = m.forfeit ? null : m.sb; // on remet l'ancien score dans les champs
      Object.assign(m, { sa: null, sb: null, forfeit: null }); commit();
      const ia = $(`[data-sa="${m.id}"]`), ib = $(`[data-sb="${m.id}"]`); if (ia) { ia.value = keepA ?? ''; ib.value = keepB ?? ''; ia.focus(); }
      return;
    }
    if (d.bok) {
      const [r, i] = d.bok.split(':').map(Number), m = state.bracket.rounds[r][i];
      const sa = num($(`[data-ba="${d.bok}"]`).value), sb = num($(`[data-bb="${d.bok}"]`).value);
      if (sa == null || sb == null) { alertMsg('Entre le score des deux équipes.'); return; }
      if (sa === sb) { alertMsg('Pas de match nul : il faut un vainqueur.'); return; }
      Object.assign(m, { sa, sb, forfeit: null }); commit(); return;
    }
    if (d.bff) { const [r, i, side] = d.bff.split(':'); Object.assign(state.bracket.rounds[+r][+i], { forfeit: side }); commit(); return; }
    if (d.bedit) {
      const [r, i] = d.bedit.split(':').map(Number), m = state.bracket.rounds[r][i];
      const later = state.bracket.rounds.slice(r + 1).some((round, k) => result(round[i >> (k + 1)]));
      if (later && !confirm('Les résultats des tours suivants liés à ce match seront effacés. Continuer ?')) return;
      Object.assign(m, { sa: null, sb: null, forfeit: null }); clearDownstream(state.bracket, r, i); commit(); return;
    }
    switch (t.id) {
      case 'bulk-add': {
        let added = 0;
        $('#bulk').value.split('\n').forEach((line) => {
          line = line.trim(); if (!line) return;
          let name = '';
          const c = line.indexOf(':'); if (c > -1) { name = line.slice(0, c); line = line.slice(c + 1); }
          const parts = line.split(/\s*(?:\/|&|\+|,|\set\s)\s*/).filter(Boolean);
          if (parts.length >= 2 && addTeam(parts[0], parts[1], name)) added++;
        });
        if (added) { $('#bulk').value = ''; commit(); } else alertMsg('Aucune ligne valide. Format : Joueur1 / Joueur2');
        break;
      }
      case 'draw': {
        const players = shuffle($('#solo').value.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean));
        if (players.length < 2) { alertMsg('Il faut au moins 2 joueurs.'); break; }
        const extra = players.length % 2 ? players.pop() : null;
        for (let i = 0; i < players.length; i += 2) addTeam(players[i], players[i + 1]);
        $('#solo').value = extra || '';
        commit();
        if (extra) alertMsg(`Nombre impair : ${extra} attend un partenaire (laissé dans la liste).`);
        break;
      }
      case 'clear-teams': if (state.teams.length && confirm('Effacer toutes les équipes ?')) { state.teams = []; commit(); } break;
      case 'start': startTournament(); break;
      case 'reset':
        if (confirm('Recommencer le tournoi ? Les matchs et l\'arbre seront effacés, les équipes sont conservées.')) {
          Object.assign(state, { started: false, format: null, groups: [], matches: [], bracket: null }); commit();
        }
        break;
      case 'make-bracket': makeBracketNow(); break;
      case 'export': {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'tournoi-babyfoot.json'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        break;
      }
    }
  });

  function alertMsg(msg) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#FFD23F;color:#0E1A2B;font-weight:700;padding:12px 18px;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.4);z-index:50;max-width:90vw'; document.body.appendChild(el); }
    el.textContent = msg; el.hidden = false;
    clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 3500);
  }

  // Valider avec Entrée dans un champ de score
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const inp = e.target.closest('input[data-sa],input[data-sb],input[data-ba],input[data-bb]');
    if (!inp) return;
    e.preventDefault();
    const id = inp.dataset.sa || inp.dataset.sb, bid = inp.dataset.ba || inp.dataset.bb;
    const btn = id ? $(`[data-ok="${id}"]`) : $(`[data-bok="${bid}"]`);
    btn && btn.click();
  });

  $('#team-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (addTeam($('#p1').value, $('#p2').value, $('#tname').value)) {
      $('#p1').value = ''; $('#p2').value = ''; $('#tname').value = '';
      commit(); $('#p1').focus();
    }
  });

  document.querySelectorAll('input[name=fmt]').forEach((r) => r.addEventListener('change', () => { state.format = r.value; commit(); }));
  const bindNum = (id, key, min, max) => $(id).addEventListener('change', (e) => {
    const v = Math.min(max, Math.max(min, parseInt(e.target.value, 10) || DEFAULTS[key]));
    state.settings[key] = v; if (key === 'threshold') state.format = null; commit();
  });
  bindNum('#s-threshold', 'threshold', 3, 12); bindNum('#s-groupsize', 'groupSize', 3, 6);
  bindNum('#s-qualif', 'qualif', 1, 4); bindNum('#s-target', 'target', 1, 20);
  bindNum('#s-dur', 'dur', 2, 30); bindNum('#s-tables', 'tables', 1, 6);
  $('#s-final').addEventListener('change', (e) => { state.settings.final = e.target.checked; commit(); });

  $('#import').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    f.text().then((txt) => {
      try { const s = JSON.parse(txt); if (!Array.isArray(s.teams)) throw 0; state = { ...fresh(), ...s, settings: { ...DEFAULTS, ...(s.settings || {}) } }; commit(); alertMsg('Tournoi importé.'); }
      catch (err) { alertMsg('Fichier invalide.'); }
    });
    e.target.value = '';
  });

  render();
})();
