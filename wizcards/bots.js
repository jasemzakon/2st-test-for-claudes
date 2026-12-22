// Wizcards bots: simple role-aware players. botAct(state, seat) returns one action.
// Bots only use what their seat could know: their role, revealed roles, and the public history of who attacked or helped whom.
(function (root) {
  const E = (typeof module !== 'undefined') ? require('./engine.js') : root.WE;
  const VAL = { mezcalito: 9, espejito: 8, nel: 7, zapazote: 7, zapazo: 6, porti: 5, dynamitos: 6, libro: 6, otra: 5, salud: 5, casa: 4, sniperito: 5, palote: 4, baston: 4, wandita: 3, varita: 3, poncho: 5, escoba: 5, bola: 4, chihuahua: 6, amuleto: 4, bote: 4, abracadios: 4, unas: 4, mano: 3, plaga: 4, salsa: 3, botanas: 3, regalito: 2, cambiazo: 1 };
  const ct = (st, id) => st.cards[id].t;
  const val = (st, id) => VAL[ct(st, id)] || 3;
  const h = (m, a, b) => m[a + '>' + b] || 0;
  const noise = (st, i, j) => { const x = Math.sin((st.turns + 1) * 12.9898 + i * 78.233 + j * 37.719) * 43758.5453; return x - Math.floor(x); };

  // >0 = enemy, <0 = friend, from seat i's point of view
  function enemyScore(st, i, j) {
    if (i === j) return -99;
    const P = st.players, me = P[i], q = P[j], A = st.hist.atk, H = st.hist.help;
    const meroIdx = P.findIndex(p => p.role === 'mero');
    const knowMero = me.role === 'compadre' || me.role === 'mero' || P[meroIdx].revealed;
    const r = q.revealed ? q.role : null;
    const n = noise(st, i, j) * 0.6;
    if (me.role === 'mero' || me.role === 'compadre') {
      if (j === meroIdx) return -50;
      if (r === 'compadre') return -20;
      if (r === 'revoltoso' || r === 'lobo') return 20;
      return h(A, j, meroIdx) * 3 + Object.keys(A).filter(k => k.startsWith(j + '>')).length * 0.3 - h(H, j, meroIdx) * 2 + n;
    }
    if (me.role === 'revoltoso') {
      if (r === 'revoltoso') return -20;
      if (knowMero) return j === meroIdx ? 30 : (r === 'compadre' ? 8 : 1 + n);
      // guess the leader: whoever others protect, and whoever hunts rebels
      let s = n;
      P.forEach((o, k) => { if (k !== j) s += h(H, k, j) * 1.5; if (o.revealed && o.role === 'revoltoso') s += h(A, j, k) * 2; });
      s += h(A, j, i) * 2;
      return s + 0.5;
    }
    // lobo: keep the leader alive while rebels live, then finish it
    const rebelsLeft = st.players.some(p => p.alive && p.role === 'revoltoso');
    if (j === meroIdx && knowMero) return rebelsLeft ? -5 : 30;
    if (r === 'revoltoso') return 15;
    let s = h(A, j, i) * 3 + n + 0.5;
    if (knowMero) s += h(A, j, meroIdx) * 2;
    return s;
  }
  function rank(st, i, list) { return list.map(j => ({ j, s: enemyScore(st, i, j) })).sort((a, b) => b.s - a.s); }
  const worst = (st, ids, n) => ids.slice().sort((a, b) => val(st, a) - val(st, b)).slice(0, n);

  function botAct(st, i) {
    if (st.status === 'picking') { const p = st.players[i]; return p.wiz ? null : { a: 'pickwiz', wiz: p.offers[0] }; }
    const p = st.players[i];
    const ro = E.responseOptions(st, i);
    if (ro) return respond(st, i, ro);
    return turn(st, i, p);
  }

  function respond(st, i, ro) {
    const pd = st.pending, p = st.players[i];
    if (ro.kind === 'guard') {
      const t = pd.queue[0], s = enemyScore(st, i, t);
      return (s < -10 || (s < 0 && p.role !== 'revoltoso')) && ro.guard.length ? { a: 'guard', card: ro.guard[0] } : { a: 'pass' };
    }
    if (ro.kind === 'shot') {
      if (ro.poncho) return { a: 'poncho' };
      if (ro.shift) return { a: 'shift' };
      if (ro.mirror && ro.mirror.length) {
        const opts = E.aliveIdx(st).filter(j => j !== i && E.distance(st, i, j) <= E.weaponRange(st, i));
        const best = rank(st, i, opts)[0];
        if (best && best.s > 0) return { a: 'mirror', card: ro.mirror[0], target: best.j };
      }
      if (ro.cards.length) return { a: 'card', card: ro.cards[0] };
      return { a: 'take' };
    }
    if (ro.kind === 'plaga' || ro.kind === 'duel') return ro.cards.length ? { a: 'card', card: ro.cards[0] } : { a: 'take' };
    if (ro.kind === 'salsa') {
      if (ro.discard2 && (p.life <= 2 || p.hand.length >= 4)) return { a: 'discard2', cards: worst(st, p.hand, 2) };
      return { a: 'take' };
    }
    if (ro.kind === 'store') return { a: 'pick', card: ro.store.slice().sort((a, b) => val(st, b) - val(st, a))[0] };
    if (ro.kind === 'flamel') return { a: 'return', card: worst(st, ro.flamel, 1)[0] };
    return { a: 'take' };
  }

  function turn(st, i, p) {
    const can = id => !E.playBlock(st, i, id);
    const of = t => p.hand.filter(id => ct(st, id) === t && can(id));
    const first = t => of(t)[0];
    const others = E.aliveIdx(st).filter(j => j !== i);
    const ranked = rank(st, i, others);
    const enemies = ranked.filter(x => x.s > 0.4);
    const friendsList = ranked.filter(x => x.s < -5).map(x => x.j);
    const tgtFor = id => { const v = E.validTargets(st, i, id); const r = rank(st, i, v).filter(x => x.s > 0.4); return r.length ? r[0].j : null; };
    let c;
    // healing
    if (p.wiz === 'paracelsus' && p.life < p.max && p.hand.length >= 4) return { a: 'ability', cards: worst(st, p.hand, 2) };
    if ((c = first('mezcalito'))) {
      if (p.wiz === 'curandera') { const v = E.validTargets(st, i, c); const pick = p.life < p.max ? i : v.find(j => friendsList.includes(j)); if (pick != null && v.includes(pick)) return { a: 'play', card: c, target: pick }; }
      else if (p.life < p.max) return { a: 'play', card: c };
    }
    if (p.life < p.max && (c = first('casa'))) return { a: 'play', card: c };
    if ((c = first('salud')) && p.life < p.max) {
      const v = E.validTargets(st, i, c); const pick = v.find(j => friendsList.includes(j)) ?? rank(st, i, v).reverse()[0]?.j;
      if (pick != null) return { a: 'play', card: c, target: pick };
    }
    // gear
    for (const id of p.hand) {
      if (!can(id)) continue;
      const t = ct(st, id), K = E.D.cards[t];
      if (K.kind !== 'g') continue;
      if (K.weapon) { if (K.weapon > E.weaponRange(st, i) || (t === 'varita' && E.weaponRange(st, i) <= 1)) return { a: 'play', card: id }; continue; }
      if (t === 'bote') { const j = tgtFor(id); if (j != null) return { a: 'play', card: id, target: j }; continue; }
      if (t === 'amuleto') {
        const v = E.validTargets(st, i, id);
        let j = v.find(x => friendsList.includes(x));
        if (j == null && p.role === 'revoltoso') { const lead = rank(st, i, v)[0]; if (lead && st.turns % 3 === 0) j = lead.j; } // a little fake friendship
        if (j != null) return { a: 'play', card: id, target: j };
        continue;
      }
      return { a: 'play', card: id };
    }
    // draw
    for (const t of ['libro', 'otra', 'botanas']) if ((c = first(t))) return { a: 'play', card: c };
    // attack
    const shots = p.hand.filter(id => E.isShot(st, i, id) && can(id)).sort((a, b) => (ct(st, b) === 'zapazote') - (ct(st, a) === 'zapazote'));
    for (const id of shots) {
      const j = tgtFor(id);
      if (j != null) {
        const golem = p.wiz === 'loew' && E.combo(st, 'golem') && !p.golem;
        return { a: 'play', card: id, target: j, golem };
      }
    }
    if ((c = first('dynamitos')) && (p.role === 'revoltoso' || p.role === 'lobo' || enemies.length > friendsList.length + 1)) return { a: 'play', card: c };
    if ((c = first('plaga')) && (p.role === 'revoltoso' || p.role === 'lobo' || enemies.length > friendsList.length + 1)) return { a: 'play', card: c };
    for (const t of ['abracadios', 'unas', 'salsa']) if ((c = first(t))) { const j = tgtFor(c); if (j != null) return { a: 'play', card: c, target: j, pick: 'hand' }; }
    if ((c = first('mano')) && p.hand.filter(id => ct(st, id) === 'zapazo').length >= 2) { const j = tgtFor(c); if (j != null) return { a: 'play', card: c, target: j }; }
    // gifts: pass junk on if over the hand limit
    const lim = E.handLimit(st, i);
    if ((c = first('regalito')) && p.hand.length - 1 > lim) {
      const v = E.validTargets(st, i, c); const j = v.find(x => friendsList.includes(x)) ?? rank(st, i, v)[0]?.j;
      const give = friendsList.includes(j) ? p.hand.filter(x => x !== c).sort((a, b) => val(st, b) - val(st, a)).slice(0, 1) : worst(st, p.hand.filter(x => x !== c), 2);
      if (j != null && give.length) return { a: 'play', card: c, target: j, gift: give };
    }
    const over = p.hand.length - lim;
    return { a: 'end', discard: over > 0 ? worst(st, p.hand, over) : [] };
  }

  const API = { botAct, enemyScore };
  if (typeof module !== 'undefined') module.exports = API; else root.WB = API;
})(this);
