/* Tournoi de babyfoot – gestion locale (aucun serveur, sauvegarde dans le navigateur) */
(function () {
  'use strict';

  const KEY = 'tournoi-babyfoot-v2';
  const BYE = '__bye';
  const DEFAULTS = { threshold: 6, groupSize: 4, qualif: 2, target: 10, final: true, dur: 8, tables: 1 };
  const LETTERS = 'ABCDEFGHIJKLMNOP';

  let state = load();

  /* ---------- Sauvegarde ---------- */
  function fresh() {
    return { teams: [], settings: { ...DEFAULTS }, fmt: null, groups: [], matches: [], ko: null, tab: 'equipes' };
  }
  function normalize(s) { return { ...fresh(), ...s, settings: { ...DEFAULTS, ...(s.settings || {}) } }; }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (e) { /* stockage indisponible */ }
    return fresh();
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }
  function commit() { save(); render(); }

  /* ---------- Outils ---------- */
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const team = (id) => state.teams.find((t) => t.id === id);
  const teamName = (id) => { const t = team(id); return t ? t.name : '?'; };
  const ordinal = (r) => (r === 0 ? '1er' : `${r + 1}e`);

  function addTeam(p1, p2, name) {
    p1 = p1.trim(); p2 = p2.trim(); name = (name || '').trim();
    if (!p1 || !p2) return false;
    state.teams.push({ id: uid(), p1, p2, name: name || `${p1} & ${p2}` });
    return true;
  }

  /* ---------- Résultats ---------- */
  function result(m) {
    if (!m) return null;
    if (m.forfeit) {
      const t = state.settings.target;
      return m.forfeit === 'a' ? { winner: 'b', ga: 0, gb: t } : { winner: 'a', ga: t, gb: 0 };
    }
    if (m.sa == null || m.sb == null || m.sa === m.sb) return null;
    return { winner: m.sa > m.sb ? 'a' : 'b', ga: m.sa, gb: m.sb };
  }
  const hasResults = () => state.matches.some(result) || (state.ko && state.ko.rounds.some((r) => r.some((m) => m.pa && result(m))));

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
  function makeGroups(ids) {
    const k = Math.max(2, Math.round(ids.length / state.settings.groupSize));
    const groups = Array.from({ length: k }, (_, i) => ({ name: 'Poule ' + LETTERS[i], teams: [] }));
    ids.forEach((id, i) => groups[i % k].teams.push(id));
    return groups;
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

  /* ---------- Arbre ---------- */
  function seedPositions(P) {
    let arr = [1, 2];
    while (arr.length < P) { const L = arr.length * 2 + 1; arr = arr.flatMap((s) => [s, L - s]); }
    return arr;
  }
  function buildFirstRound(seeds) {
    let P = 2; while (P < seeds.length) P *= 2;
    const pos = seedPositions(P);
    const slots = pos.map((p) => (p <= seeds.length ? seeds[p - 1] : BYE));
    const pairs = [];
    for (let i = 0; i < P; i += 2) pairs.push([slots[i], slots[i + 1]]);
    // pas deux équipes de la même poule au premier tour
    const grp = (s) => (s === BYE ? -1 : s.g);
    for (let i = 0; i < pairs.length; i++) {
      const [x, y] = pairs[i];
      if (grp(x) < 0 || grp(x) !== grp(y)) continue;
      for (let j = 0; j < pairs.length; j++) {
        if (j === i) continue;
        const [u, w] = pairs[j];
        if (w !== BYE && grp(w) !== grp(x) && grp(u) !== grp(y)) { pairs[i][1] = w; pairs[j][1] = y; break; }
      }
    }
    return pairs;
  }
  function makeKO(fmt, groups) {
    let seeds;
    if (fmt === 'rr') {
      if (!state.settings.final || groups[0].teams.length < 3) return null;
      seeds = [{ g: 0, rank: 0 }, { g: 0, rank: 1 }];
    } else {
      const q = Math.min(state.settings.qualif, ...groups.map((g) => g.teams.length));
      seeds = [];
      for (let r = 0; r < q; r++) {
        const order = groups.map((_, gi) => gi);
        if (r % 2) order.reverse();
        order.forEach((g) => seeds.push({ g, rank: r }));
      }
    }
    const first = buildFirstRound(seeds);
    const rounds = [first.map(([a, b]) => ({ a, b }))];
    let n = first.length;
    while (n > 1) { n /= 2; rounds.push(Array.from({ length: n }, () => ({}))); }
    return { rounds };
  }
  function resolveSeed(ref) {
    if (ref === BYE) return BYE;
    if (groupDone(ref.g)) return standings(ref.g)[ref.rank].id;
    const where = state.fmt === 'rr' ? 'du championnat' : state.groups[ref.g].name;
    return `ph:${ordinal(ref.rank)} ${where}`;
  }
  const isTeam = (k) => k && k !== BYE && !String(k).startsWith('ph:');
  function participants(r, i) {
    if (r === 0) { const m = state.ko.rounds[0][i]; return { a: resolveSeed(m.a), b: resolveSeed(m.b) }; }
    return { a: winnerOf(r - 1, 2 * i), b: winnerOf(r - 1, 2 * i + 1) };
  }
  function koResult(r, i) {
    const m = state.ko.rounds[r][i], { a, b } = participants(r, i);
    if (!isTeam(a) || !isTeam(b) || m.pa !== a || m.pb !== b) return null; // résultat valable seulement pour ces deux équipes
    return result(m);
  }
  function winnerOf(r, i) {
    const { a, b } = participants(r, i);
    if (a === BYE && b === BYE) return BYE;
    if (b === BYE) return a;
    if (a === BYE) return b;
    const res = koResult(r, i);
    return res ? (res.winner === 'a' ? a : b) : undefined;
  }
  function roundName(r, total) {
    const left = total - r;
    return left === 1 ? 'Finale' : left === 2 ? 'Demi-finales' : left === 3 ? 'Quarts de finale' : left === 4 ? '8es de finale' : `Tour ${r + 1}`;
  }
  function champion() {
    if (!state.fmt) return null;
    if (state.ko) { const w = winnerOf(state.ko.rounds.length - 1, 0); return isTeam(w) ? w : null; }
    return groupDone(0) ? standings(0)[0].id : null;
  }

  /* ---------- Génération ---------- */
  function generate(fmt) {
    const ids = shuffle(state.teams.map((t) => t.id));
    state.fmt = fmt;
    state.groups = fmt === 'rr' ? [{ name: 'Championnat', teams: ids }] : makeGroups(ids);
    state.matches = [];
    state.groups.forEach((g, gi) => roundRobin(g.teams).forEach((pairs, r) => pairs.forEach(([a, b]) =>
      state.matches.push({ id: uid(), g: gi, round: r, a, b, sa: null, sb: null, forfeit: null }))));
    state.ko = makeKO(fmt, state.groups);
  }
  function canFormat(fmt) { return fmt === 'rr' ? state.teams.length >= 2 : state.teams.length >= 6; }
  function regenerateIfFree() { if (state.fmt && !hasResults()) { if (canFormat(state.fmt)) generate(state.fmt); else clearTournament(); } }
  function clearTournament() { Object.assign(state, { fmt: null, groups: [], matches: [], ko: null }); }

  function plan(fmt) {
    const n = state.teams.length, s = state.settings;
    if (!canFormat(fmt)) return null;
    let groupM, koM, perMin, perMax, groupsCount = 1;
    if (fmt === 'rr') {
      groupM = n * (n - 1) / 2; koM = s.final && n >= 3 ? 1 : 0; perMin = n - 1; perMax = n - 1 + koM;
    } else {
      const k = Math.max(2, Math.round(n / s.groupSize)); groupsCount = k;
      const sizes = Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));
      groupM = sizes.reduce((a, x) => a + x * (x - 1) / 2, 0);
      const Q = k * Math.min(s.qualif, Math.min(...sizes)); koM = Q - 1;
      let P = 2; while (P < Q) P *= 2;
      perMin = Math.min(...sizes) - 1; perMax = Math.max(...sizes) - 1 + Math.log2(P);
    }
    const total = groupM + koM, minutes = Math.ceil(total / s.tables) * s.dur, endMin = 600 + minutes;
    return { total, groupM, koM, perMin, perMax, groupsCount, end: `${Math.floor(endMin / 60)}h${String(endMin % 60).padStart(2, '0')}` };
  }

  /* ---------- Rendu ---------- */
  function render() {
    document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
    document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== 'tab-' + state.tab; });
    renderStatus(); renderTeams(); renderFormats(); renderTree();
  }

  function renderStatus() {
    const n = state.teams.length;
    let s = `${n} équipe${n > 1 ? 's' : ''}`;
    if (state.fmt) s += state.fmt === 'rr' ? ' · Championnat' : ` · ${state.groups.length} poules`;
    const c = champion(); if (c) s += ` · Vainqueur : ${teamName(c)}`;
    $('#status').textContent = s;
  }

  function renderTeams() {
    const locked = hasResults();
    $('#team-count').textContent = state.teams.length;
    $('#lock-msg').hidden = !locked;
    ['#team-form button', '#bulk-add', '#draw', '#clear-teams'].forEach((s) => { $(s).disabled = locked; });
    const list = $('#team-list');
    if (!state.teams.length) { list.innerHTML = '<li class="empty" style="grid-column:1/-1">Aucune équipe pour l\'instant.</li>'; return; }
    list.innerHTML = state.teams.map((t) => `
      <li>
        <div class="tinfo"><div class="tname">${esc(t.name)}</div><div class="tplayers">${esc(t.p1)} · ${esc(t.p2)}</div></div>
        ${locked ? '' : `<button class="icon-btn" type="button" data-del="${t.id}" aria-label="Supprimer ${esc(t.name)}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>
        </button>`}
      </li>`).join('');
  }

  function renderFormats() {
    const n = state.teams.length, s = state.settings;
    const reco = n <= s.threshold ? 'rr' : 'groups';
    const card = (fmt, title, desc) => {
      const p = plan(fmt), sel = state.fmt === fmt;
      const info = p
        ? `<span class="fmt-stats"><strong>${p.total} matchs</strong>${fmt === 'groups' ? ` · ${p.groupsCount} poules` : ''} · ${p.perMin === p.perMax ? p.perMin : p.perMin + ' à ' + p.perMax} par équipe · fin ≈ ${p.end}</span>`
        : `<span class="fmt-stats">${fmt === 'rr' ? 'Il faut au moins 2 équipes' : 'Il faut au moins 6 équipes'}</span>`;
      return `<button type="button" class="fmt ${sel ? 'sel' : ''}" data-fmt="${fmt}" aria-pressed="${sel}" ${p ? '' : 'disabled'}>
        <span class="fmt-head"><strong>${title}</strong>${reco === fmt && n >= 2 ? '<span class="badge">Conseillé</span>' : ''}</span>
        <span class="fmt-desc">${desc}</span>${info}</button>`;
    };
    $('#formats').innerHTML =
      card('rr', 'Championnat', `Tout le monde joue contre tout le monde${s.final ? ', puis finale entre les 2 premiers' : ''}.`) +
      card('groups', 'Poules + arbre final', `Poules d'environ ${s.groupSize}, les ${s.qualif} premiers de chaque poule passent dans l'arbre.`);
    $('#tournament-actions').innerHTML = state.fmt
      ? `<button class="btn small" type="button" id="redraw">Nouveau tirage au sort</button><button class="btn small ghost" type="button" id="reset">Recommencer</button>`
      : '';
    const locked = hasResults();
    $('#s-groupsize').value = s.groupSize; $('#s-qualif').value = s.qualif; $('#s-target').value = s.target;
    $('#s-dur').value = s.dur; $('#s-tables').value = s.tables; $('#s-threshold').value = s.threshold; $('#s-final').checked = s.final;
    ['#s-groupsize', '#s-qualif', '#s-final', '#s-target'].forEach((id) => { $(id).disabled = locked; });
  }

  // une ligne de match de poule / championnat
  function matchRow(m) {
    const r = result(m), A = esc(teamName(m.a)), B = esc(teamName(m.b));
    const ca = r ? (r.winner === 'a' ? 'win' : 'lose') : '', cb = r ? (r.winner === 'b' ? 'win' : 'lose') : '';
    const left = r ? (m.forfeit ? '<span class="tag" title="Forfait">F</span>' : '<span></span>') : `<button class="ff" type="button" data-ff="${m.id}:a" aria-label="Forfait de ${A}" title="Forfait">F</button>`;
    const right = r ? `<button class="ed" type="button" data-edit="${m.id}" aria-label="Modifier le score ${A} contre ${B}" title="Modifier">✎</button>` : `<button class="ff" type="button" data-ff="${m.id}:b" aria-label="Forfait de ${B}" title="Forfait">F</button>`;
    const mid = r
      ? `<span class="sc"><b>${r.ga}</b>–<b>${r.gb}</b></span>`
      : `<span class="sc"><input type="number" min="0" inputmode="numeric" aria-label="Buts ${A}" data-m="${m.id}:a" value="${m.sa ?? ''}">–<input type="number" min="0" inputmode="numeric" aria-label="Buts ${B}" data-m="${m.id}:b" value="${m.sb ?? ''}"></span>`;
    return `<div class="mrow ${r ? 'done' : ''}">${left}<span class="n na ${ca}">${A}</span>${mid}<span class="n nb ${cb}">${B}</span>${right}</div>`;
  }

  function groupCard(g, gi) {
    const rows = standings(gi), done = groupDone(gi);
    const q = state.fmt === 'groups' ? Math.min(state.settings.qualif, g.teams.length) : (state.ko ? 2 : 1);
    const ms = state.matches.filter((m) => m.g === gi);
    const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
    const played = ms.filter(result).length;
    return `<div class="gcard">
      <div class="ghead"><h3>${esc(g.name)}</h3><span class="hint">${played}/${ms.length} matchs${done ? ' ✓' : ''}</span></div>
      <table class="mini-table"><thead><tr><th>#</th><th class="tn">Équipe</th><th>J</th><th>V</th><th>Diff</th></tr></thead><tbody>
      ${rows.map((x, i) => `<tr class="${i < q ? 'q' : ''}"><td>${i + 1}</td><td class="tn">${esc(teamName(x.id))}</td><td>${x.j}</td><td><b>${x.v}</b></td><td>${x.bp - x.bc > 0 ? '+' : ''}${x.bp - x.bc}</td></tr>`).join('')}
      </tbody></table>
      ${rounds.map((r) => `<div class="round-title">Tour ${r + 1}</div>${ms.filter((m) => m.round === r).map(matchRow).join('')}`).join('')}
    </div>`;
  }

  function bracketHTML() {
    const ko = state.ko;
    const W = 210, GAP = 40, H = 80, S = H + 26, TOP = 30;
    const R = ko.rounds.length, n0 = ko.rounds[0].length;
    const width = (R + 1) * W + R * GAP, height = Math.max(TOP + n0 * S, TOP + 130);
    const yc = (r, i) => TOP + (i + 0.5) * S * Math.pow(2, r);
    const label = (k) => (k === BYE ? 'Exempt' : !k ? 'À déterminer' : String(k).startsWith('ph:') ? k.slice(3) : teamName(k));
    let html = '', lines = '';
    for (let r = 0; r < R; r++) {
      const x = r * (W + GAP);
      html += `<div class="bcol-title" style="left:${x}px">${roundName(r, R)}</div>`;
      ko.rounds[r].forEach((m, i) => {
        const { a, b } = participants(r, i);
        const ready = isTeam(a) && isTeam(b);
        const res = ready ? koResult(r, i) : null;
        const wk = winnerOf(r, i);
        const slot = (k, side) => {
          const cls = !isTeam(k) ? 'tbd' : isTeam(wk) ? (wk === k ? 'win' : 'lose') : '';
          let tail = '';
          if (res) tail = `<span class="bsc">${side === 'a' ? res.ga : res.gb}</span>` + (side === 'b' ? `<button class="ed" type="button" data-kedit="${r}:${i}" aria-label="Modifier ce match" title="Modifier">✎</button>` : '<span class="spacer"></span>');
          else if (ready) tail = `<input type="number" min="0" inputmode="numeric" aria-label="Buts ${esc(label(k))}" data-k="${r}:${i}:${side}" value="${m.pa === a && m.pb === b ? (m['s' + side] ?? '') : ''}"><button class="ff" type="button" data-kff="${r}:${i}:${side}" aria-label="Forfait de ${esc(label(k))}" title="Forfait">F</button>`;
          else if (k === BYE) tail = '';
          return `<div class="bslot ${cls}"><span class="n">${esc(label(k))}</span>${tail}</div>`;
        };
        html += `<div class="bmatch ${res ? 'done' : ''}" style="left:${x}px;top:${yc(r, i) - H / 2}px;height:${H}px">${slot(a, 'a')}${slot(b, 'b')}</div>`;
        const x1 = x + W, xm = x1 + GAP / 2, x2 = x1 + GAP, y1 = yc(r, i), y2 = r < R - 1 ? yc(r + 1, i >> 1) : y1;
        lines += `<path d="M${x1} ${y1} H${xm} V${y2} H${x2}" />`;
      });
    }
    // case du vainqueur
    const xw = R * (W + GAP), c = champion();
    html += `<div class="bcol-title" style="left:${xw}px">Vainqueur</div>
      <div class="bwin ${c ? 'ok' : ''}" style="left:${xw}px;top:${yc(R - 1, 0) - 40}px"><svg class="cup" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg><span>${c ? esc(teamName(c)) : 'À déterminer'}</span></div>`;
    return `<div class="bracket" style="width:${width}px;height:${height}px">
      <svg class="lines" width="${width}" height="${height}" aria-hidden="true"><g fill="none" stroke="#3B5072" stroke-width="2">${lines}</g></svg>${html}</div>`;
  }

  function renderTree() {
    const v = $('#tree');
    if (!state.fmt) {
      v.innerHTML = `<div class="card"><p class="empty">${state.teams.length < 2 ? 'Inscris au moins 2 équipes dans l\'onglet « Équipes ».' : 'Clique sur un format ci-dessus : le tournoi complet s\'affiche ici avec tous les matchs.'}</p></div>`;
      return;
    }
    const c = champion();
    const p = plan(state.fmt);
    let html = c ? `<div class="champion"><div class="lbl">Vainqueur du tournoi</div><div class="who">${esc(teamName(c))}</div><div class="pl">${esc(team(c).p1)} & ${esc(team(c).p2)} remportent le titre intra custom !</div></div>` : '';
    html += `<div class="card"><div class="row between"><h2>${state.fmt === 'rr' ? 'Championnat' : 'Poules + arbre final'}</h2>
      <span class="hint">${p ? `${p.total} matchs · fin estimée ≈ ${p.end}` : ''}</span></div>
      <p class="hint">Entre les scores directement dans le tableau : le classement et l'arbre se mettent à jour tout seuls. « F » = forfait (plus de 5 min de retard).</p>
      <div class="tree-scroll"><div class="tree">
        <div class="stage"><div class="stage-title">${state.fmt === 'rr' ? 'Tous les matchs' : 'Phase de poules'}</div>
          <div class="stage-groups ${state.groups.length > 1 ? 'multi' : ''}">${state.groups.map(groupCard).join('')}</div></div>
        ${state.ko ? `<div class="stage-arrow" aria-hidden="true">→</div><div class="stage"><div class="stage-title">Phase finale</div>${bracketHTML()}</div>` : ''}
      </div></div></div>`;
    v.innerHTML = html;
  }

  /* ---------- Saisie des scores ---------- */
  const num = (v) => (v === '' || v == null ? null : Math.max(0, parseInt(v, 10)));
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.m) {
      const [id, side] = el.dataset.m.split(':');
      const m = state.matches.find((x) => x.id === id);
      m['s' + side] = num(el.value);
      finishScore(m);
    } else if (el.dataset.k) {
      const [r, i, side] = el.dataset.k.split(':'), m = state.ko.rounds[+r][+i], { a, b } = participants(+r, +i);
      if (m.pa !== a || m.pb !== b) Object.assign(m, { pa: a, pb: b, sa: null, sb: null, forfeit: null });
      m['s' + side] = num(el.value);
      finishScore(m);
    }
  });
  function finishScore(m) {
    m.forfeit = null;
    if (m.sa != null && m.sb != null) {
      if (m.sa === m.sb) { save(); toast('Pas de match nul au babyfoot : il faut un vainqueur.'); return; }
      commit();
    } else save(); // un seul score saisi : on attend l'autre
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target.dataset.m || e.target.dataset.k)) { e.preventDefault(); e.target.blur(); }
  });

  /* ---------- Clics ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.tab) { state.tab = d.tab; commit(); return; }
    if (d.del) { state.teams = state.teams.filter((x) => x.id !== d.del); regenerateIfFree(); commit(); return; }
    if (d.fmt) {
      if (state.fmt === d.fmt) return;
      if (hasResults() && !confirm('Des scores ont déjà été saisis. Changer de format efface tout le tournoi. Continuer ?')) return;
      generate(d.fmt); commit(); return;
    }
    if (d.ff) { const [id, side] = d.ff.split(':'); const m = state.matches.find((x) => x.id === id); Object.assign(m, { forfeit: side, sa: null, sb: null }); commit(); return; }
    if (d.edit) { Object.assign(state.matches.find((x) => x.id === d.edit), { sa: null, sb: null, forfeit: null }); commit(); return; }
    if (d.kff) {
      const [r, i, side] = d.kff.split(':'), { a, b } = participants(+r, +i);
      Object.assign(state.ko.rounds[+r][+i], { pa: a, pb: b, forfeit: side, sa: null, sb: null }); commit(); return;
    }
    if (d.kedit) { const [r, i] = d.kedit.split(':').map(Number); Object.assign(state.ko.rounds[r][i], { sa: null, sb: null, forfeit: null }); commit(); return; }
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
        if (added) { $('#bulk').value = ''; regenerateIfFree(); commit(); } else toast('Aucune ligne valide. Format : Joueur1 / Joueur2');
        break;
      }
      case 'draw': {
        const players = shuffle($('#solo').value.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean));
        if (players.length < 2) { toast('Il faut au moins 2 joueurs.'); break; }
        const extra = players.length % 2 ? players.pop() : null;
        for (let i = 0; i < players.length; i += 2) addTeam(players[i], players[i + 1]);
        $('#solo').value = extra || '';
        regenerateIfFree(); commit();
        if (extra) toast(`Nombre impair : ${extra} attend un partenaire (laissé dans la liste).`);
        break;
      }
      case 'clear-teams': if (state.teams.length && confirm('Effacer toutes les équipes ?')) { state.teams = []; clearTournament(); commit(); } break;
      case 'redraw':
        if (hasResults() && !confirm('Refaire le tirage efface les scores déjà saisis. Continuer ?')) break;
        generate(state.fmt); commit(); break;
      case 'reset':
        if (confirm('Recommencer ? Les matchs et scores sont effacés, les équipes sont conservées.')) { clearTournament(); commit(); }
        break;
      case 'export': {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'tournoi-babyfoot.json'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        break;
      }
    }
  });

  function toast(msg) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg; el.hidden = false;
    clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 3500);
  }

  $('#team-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (addTeam($('#p1').value, $('#p2').value, $('#tname').value)) {
      $('#p1').value = ''; $('#p2').value = ''; $('#tname').value = '';
      regenerateIfFree(); commit(); $('#p1').focus();
    }
  });

  // réglages
  const structural = ['groupSize', 'qualif', 'final'];
  const bindNum = (id, key, min, max) => $(id).addEventListener('change', (e) => {
    e.stopPropagation();
    state.settings[key] = Math.min(max, Math.max(min, parseInt(e.target.value, 10) || DEFAULTS[key]));
    if (structural.includes(key)) regenerateIfFree();
    commit();
  });
  bindNum('#s-groupsize', 'groupSize', 3, 6); bindNum('#s-qualif', 'qualif', 1, 4); bindNum('#s-target', 'target', 1, 20);
  bindNum('#s-dur', 'dur', 2, 30); bindNum('#s-tables', 'tables', 1, 6); bindNum('#s-threshold', 'threshold', 3, 12);
  $('#s-final').addEventListener('change', (e) => { state.settings.final = e.target.checked; regenerateIfFree(); commit(); });

  $('#import').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    f.text().then((txt) => {
      try { const s = JSON.parse(txt); if (!Array.isArray(s.teams)) throw 0; state = normalize(s); commit(); toast('Tournoi importé.'); }
      catch (err) { toast('Fichier invalide.'); }
    });
    e.target.value = '';
  });

  // reprise d'une ancienne sauvegarde (version 1) : on garde les équipes
  try {
    const old = localStorage.getItem('tournoi-babyfoot-v1');
    if (old && !localStorage.getItem(KEY)) { const o = JSON.parse(old); if (Array.isArray(o.teams)) { state.teams = o.teams; save(); } }
  } catch (e) { /* ignore */ }

  render();
})();
