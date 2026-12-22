// Wizcards rules engine: pure functions, state in -> new state out.
// Card, wizard, family and role data come from data.json (call WE.init(data) first).
(function (root) {
  let D = null, CARDS, WIZ, FAM, ROLES;
  function init(data) { D = data; CARDS = data.cards; WIZ = data.wizards; FAM = data.families; ROLES = data.roles; }

  let RNG = Math.random;
  const setRng = f => { RNG = f; };
  const rint = n => Math.floor(RNG() * n);
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rint(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const clone = o => JSON.parse(JSON.stringify(o));
  const SUITS = ['h', 'd', 'c', 's'];
  const suitSym = s => ({ h: '♥', d: '♦', c: '♣', s: '♠' })[s];
  const rankStr = r => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[r] || String(r);

  function buildCards() {
    const cards = {}; let i = 0, k = 0;
    for (const t in CARDS) for (let c = 0; c < CARDS[t].count; c++) {
      cards['c' + (i++)] = { t, s: SUITS[k % 4], r: 2 + (k * 5) % 13 }; k++;
    }
    return cards;
  }

  // ---------- setup ----------
  function newGame(players, opts = {}) {
    const n = players.length;
    if (n < 4 || n > 7) throw new Error('Wizcards needs 4–7 players (add bots)');
    const st = { status: 'picking', v: 0, log: [], pending: null, shots: 0, turn: 0, round: 1, turns: 0, winner: null, combos: [], opts: { turbia: !!opts.turbia }, hist: { atk: {}, help: {} }, unused: [] };
    st.cards = buildCards();
    st.deck = shuffle(Object.keys(st.cards)); st.discard = [];
    let roles;
    if (opts.turbia) {
      const pool = shuffle(D.turbia[n].slice());
      roles = pool.slice(0, n - 1).concat(['mero']); st.unused = pool.slice(n - 1);
      shuffle(roles);
    } else roles = shuffle(D.rolesets[n].slice());
    const wiz = shuffle(Object.keys(WIZ));
    const seat = shuffle(players.map((p, i) => i));
    st.players = seat.map((pi, s) => {
      const p = players[pi];
      return { id: p.id, name: p.name, bot: !!p.bot, role: roles[s], wiz: null, offers: [wiz[2 * s], wiz[2 * s + 1]], life: 0, max: 0, hand: [], eq: [], alive: true, revealed: false, sighed: false, lost: 0, watch: !!p.bot, golem: false };
    });
    st.players.forEach((p, i) => { if (p.bot) p.wiz = p.offers[rint(2)]; });
    log(st, '✦ The doors of La Cantina del Fin del Tiempo open. Pick your wizard.');
    maybeBegin(st);
    return st;
  }
  function maybeBegin(st) {
    if (st.status !== 'picking' || st.players.some(p => !p.wiz)) return;
    st.status = 'playing';
    st.players.forEach(p => { p.max = WIZ[p.wiz].life; p.life = p.max; delete p.offers; });
    const count = {}; st.players.forEach(p => { const f = WIZ[p.wiz].fam; if (f) count[f] = (count[f] || 0) + 1; });
    for (const id in FAM) { const f = FAM[id], fam = f.fam || id; if ((count[fam] || 0) >= f.min) st.combos.push(id); }
    log(st, '✦ Wizards at the table: ' + st.players.map(p => p.name + ' (' + WIZ[p.wiz].n + ')').join(', '));
    st.combos.forEach(c => log(st, `✦ Combo active: ${FAM[c].combo}: ${FAM[c].d}`));
    st.players.forEach((p, i) => drawTo(st, i, p.max));
    st.turn = rint(st.players.length); st.first = st.turn;
    startTurn(st);
  }

  function log(st, m) { st.log.push(m); if (st.log.length > 60) st.log.splice(0, st.log.length - 60); }
  const nm = (st, i) => st.players[i].name;
  const ct = (st, id) => st.cards[id].t;
  const cn = (st, id) => CARDS[ct(st, id)].n;
  const W = (st, i) => st.players[i].wiz;
  const combo = (st, c) => st.combos.includes(c);
  const bump = (m, a, b) => { const k = a + '>' + b; m[k] = (m[k] || 0) + 1; };

  function drawCard(st) {
    if (!st.deck.length) { const top = st.discard.pop(); st.deck = shuffle(st.discard); st.discard = top ? [top] : []; if (!st.deck.length) return null; }
    return st.deck.pop();
  }
  function drawTo(st, i, k = 1) { for (let j = 0; j < k; j++) { const c = drawCard(st); if (c) st.players[i].hand.push(c); } }
  const toDiscard = (st, id) => st.discard.push(id);
  function removeFromHand(st, i, id) { const h = st.players[i].hand, k = h.indexOf(id); if (k < 0) throw new Error('Card not in hand'); h.splice(k, 1); }
  function removeEq(st, i, id) { const e = st.players[i].eq, k = e.indexOf(id); if (k >= 0) e.splice(k, 1); }
  const hasEq = (st, i, t) => st.players[i].eq.find(id => ct(st, id) === t);
  const aliveIdx = st => st.players.map((p, i) => p.alive ? i : -1).filter(i => i >= 0);
  function nextAlive(st, i) { const n = st.players.length; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (st.players[j].alive) return j; } return i; }
  function othersFrom(st, i) { const q = []; let j = nextAlive(st, i); while (j !== i) { q.push(j); j = nextAlive(st, j); } return q; }
  const handLimit = (st, i) => Math.max(0, st.players[i].life) + (combo(st, 'alquimistas') && WIZ[W(st, i)].fam === 'alquimistas' ? 1 : 0);

  function check(st, i, good, label) {
    const a = drawCard(st); if (!a) return false;
    let pick = a, other = null;
    if (W(st, i) === 'dee') { other = drawCard(st); if (other && good(st.cards[other]) && !good(st.cards[a])) pick = other; }
    toDiscard(st, a); if (other) toDiscard(st, other);
    const c = st.cards[pick], ok = good(c);
    log(st, `⟡ ${nm(st, i)} flips for ${label}: ${rankStr(c.r)}${suitSym(c.s)} → ${ok ? 'yes' : 'no'}`);
    return ok;
  }

  function distance(st, a, b) {
    const al = aliveIdx(st), ia = al.indexOf(a), ib = al.indexOf(b), n = al.length;
    let d = Math.abs(ia - ib); d = Math.min(d, n - d);
    if (hasEq(st, b, 'escoba')) d++;
    if (W(st, b) === 'morgan') d++;
    if (combo(st, 'isba') && WIZ[W(st, b)].fam === 'isba') d++;
    if (hasEq(st, a, 'bola')) d--;
    if (W(st, a) === 'merlin') d--;
    return Math.max(1, d);
  }
  function weaponRange(st, i) { const w = st.players[i].eq.find(id => CARDS[ct(st, id)].weapon); return w ? CARDS[ct(st, w)].weapon : 1; }
  function shotLimit(st, i) { if (hasEq(st, i, 'varita')) return 99; return W(st, i) === 'faust' ? 2 : 1; }

  // ---------- turns ----------
  function startTurn(st) {
    st.shots = 0; st.pending = null;
    st.players.forEach(p => p.lost = 0);
    const i = st.turn, p = st.players[i];
    log(st, `— ${p.name}'s turn —`);
    const jail = hasEq(st, i, 'bote');
    if (jail) {
      const free = check(st, i, c => c.s === 'h', 'El Bote');
      removeEq(st, i, jail); toDiscard(st, jail);
      if (!free) { log(st, `▦ ${p.name} stays in El Bote and skips the turn`); advance(st); return; }
      log(st, `▦ ${p.name} breaks out of El Bote`);
    }
    let k = 2;
    if (hasEq(st, i, 'chihuahua')) k++;
    if (combo(st, 'praga') && WIZ[p.wiz].fam === 'praga' && p.life < p.max) { k++; log(st, `✦ Los Compas de Praga: ${p.name} draws 1 extra`); }
    if (p.wiz === 'flamel') {
      const before = p.hand.length; drawTo(st, i, k + 1);
      const drawn = p.hand.slice(before);
      if (drawn.length) { st.pending = { type: 'flamel', who: i, cards: drawn }; return; }
    } else drawTo(st, i, k);
  }
  function advance(st) {
    if (st.status !== 'playing') return;
    st.pending = null;
    const prev = st.turn;
    st.turn = nextAlive(st, st.turn); st.turns++;
    if (st.turn <= prev) st.round++;
    startTurn(st);
  }

  function heal(st, i, amt) { const p = st.players[i]; p.life = Math.min(p.max, p.life + amt); }
  function mezAmt(st, i) { return W(st, i) === 'medea' ? 2 : 1; }

  function damage(st, t, amt, src) {
    const p = st.players[t];
    if (!p.alive) return;
    for (let k = 0; k < amt; k++) {
      if (p.wiz === 'koschei' && p.lost >= 1) { log(st, `☠ Koschei the Deathless shrugs it off (max 1 life per turn)`); break; }
      p.life--; p.lost++;
      if (src != null && src !== t) bump(st.hist.atk, src, t);
      if (p.life > 0) {
        if (p.wiz === 'prospero') drawTo(st, t, 1);
        if (p.wiz === 'circe' && src != null && src !== t && st.players[src].alive && st.players[src].hand.length) {
          const h = st.players[src].hand, c = h.splice(rint(h.length), 1)[0]; p.hand.push(c);
          log(st, `✦ Circe takes a card from ${nm(st, src)}`);
        }
      }
      if (combo(st, 'griegas') && WIZ[p.wiz].fam === 'griegas') {
        const sis = st.players.findIndex((q, j) => j !== t && q.alive && WIZ[q.wiz].fam === 'griegas');
        if (sis >= 0) { drawTo(st, sis, 1); log(st, `✦ Las Comadres: ${nm(st, sis)} draws 1`); }
      }
    }
    if (p.life <= 0) {
      while (p.life <= 0 && aliveIdx(st).length > 2) {
        const mz = p.hand.find(id => ct(st, id) === 'mezcalito');
        if (!mz) break;
        removeFromHand(st, t, mz); toDiscard(st, mz); p.life = Math.min(p.max, p.life + mezAmt(st, t));
        log(st, `♁ ${p.name} downs a Mezcalito to stay alive`);
      }
      if (p.life <= 0 && p.role === 'mero' && !p.sighed) {
        p.sighed = true; p.revealed = true; p.life = 1;
        log(st, `♛ ÚLTIMO SUSPIRO! ${p.name} refuses to die. ${p.name} is EL MERO MERO!`);
        return;
      }
      if (p.life <= 0) kill(st, t, src);
    }
  }

  function kill(st, t, src) {
    const p = st.players[t];
    p.alive = false; p.life = 0; p.revealed = true;
    log(st, `✝ ${p.name} is dead. They were ${ROLES[p.role].n}.`);
    const cards = p.hand.concat(p.eq); p.hand = []; p.eq = [];
    const by = st.players.findIndex(q => q.alive && q.wiz === 'babayaga');
    if (by >= 0) { st.players[by].hand.push(...cards); log(st, `✦ Baba Yaga sweeps up all their cards`); }
    else cards.forEach(c => toDiscard(st, c));
    if (src != null && src !== t && st.players[src].alive) {
      if (p.role === 'revoltoso') { drawTo(st, src, 3); log(st, `✦ ${nm(st, src)} killed a Revoltoso: +3 cards`); }
      if (p.role === 'compadre' && st.players[src].role === 'mero') {
        const s = st.players[src]; s.hand.concat(s.eq).forEach(c => toDiscard(st, c)); s.hand = []; s.eq = [];
        log(st, `✦ ${nm(st, src)} killed their own Compadre and loses every card!`);
      }
    }
    if (st.pending) {
      if (st.pending.queue) st.pending.queue = st.pending.queue.filter(j => j !== t);
      if (st.pending.guards) st.pending.guards = st.pending.guards.filter(j => j !== t);
    }
    winCheck(st);
  }

  function winCheck(st) {
    const al = aliveIdx(st), roles = al.map(i => st.players[i].role);
    let w = null;
    if (!roles.includes('mero')) {
      if (!roles.includes('revoltoso') && roles.includes('lobo')) w = { team: 'lobo', text: 'El Lobo Solitario wins. El Mero Mero fell with no Revoltosos left.' };
      else w = { team: 'rebels', text: 'Los Revoltosos win. El Mero Mero has fallen!' };
    } else if (!roles.includes('revoltoso') && !roles.includes('lobo')) w = { team: 'leader', text: 'El Mero Mero and the Compadres keep the cantina!' };
    if (w) {
      w.ids = st.players.map((p, i) => i).filter(i => ROLES[st.players[i].role].team === w.team);
      st.status = 'over'; st.winner = w; st.pending = null;
      st.players.forEach(p => p.revealed = true);
      log(st, `★ ${w.text}`);
    }
  }

  function actor(st) {
    if (st.status !== 'playing') return -1;
    const pd = st.pending;
    if (pd) { if (pd.guards && pd.guards.length) return pd.guards[0]; return pd.queue ? pd.queue[0] : pd.who; }
    return st.turn;
  }

  // ---------- targets ----------
  function targetSpec(st, i, id) {
    const t = ct(st, id);
    if (t === 'zapazo' || t === 'zapazote' || (t === 'nel' && W(st, i) === 'kelley')) return 'range';
    if (t === 'unas') return 'near';
    if (['abracadios', 'mano', 'salsa', 'cambiazo', 'bote', 'salud', 'amuleto', 'regalito'].includes(t)) return 'other';
    if (t === 'mezcalito' && W(st, i) === 'curandera') return 'anyone';
    return null;
  }
  function validTargets(st, i, id) {
    const spec = targetSpec(st, i, id); if (!spec) return [];
    const t = ct(st, id);
    return aliveIdx(st).filter(j => {
      const q = st.players[j];
      if (j === i && spec !== 'anyone') return false;
      if (spec === 'range' && distance(st, i, j) > weaponRange(st, i)) return false;
      if (spec === 'near' && distance(st, i, j) > 1) return false;
      if (t === 'bote' && hasEq(st, j, 'bote')) return false;
      if (t === 'amuleto' && hasEq(st, j, 'amuleto')) return false;
      if ((t === 'abracadios' || t === 'unas') && !q.hand.length && !q.eq.length) return false;
      if (t === 'cambiazo' && !q.hand.length) return false;
      if (t === 'mezcalito' && q.life >= q.max) return false;
      return true;
    });
  }
  function isShot(st, i, id) { const t = ct(st, id); return t === 'zapazo' || t === 'zapazote' || (t === 'nel' && W(st, i) === 'kelley'); }
  function playBlock(st, i, id) {
    const t = ct(st, id), p = st.players[i];
    if (t === 'nel' && p.wiz !== 'kelley') return 'Only when you are attacked';
    if (t === 'espejito') return 'Only when a Zapazo hits you';
    if (t === 'porti') return 'Only when someone in your range is attacked';
    if (isShot(st, i, id) && st.shots >= shotLimit(st, i)) return 'Already attacked this turn';
    if (t === 'mezcalito') {
      if (aliveIdx(st).length <= 2) return 'No effect with 2 players left';
      if (p.wiz !== 'curandera' && p.life >= p.max) return 'Already at full life';
    }
    if ((t === 'regalito' || t === 'cambiazo') && p.hand.length < 2) return 'No other card to give';
    if (CARDS[t].kind === 'g' && !CARDS[t].other && hasEq(st, i, t)) return 'Already in front of you';
    if (targetSpec(st, i, id) && !validTargets(st, i, id).length) return 'No valid target';
    return null;
  }

  // ---------- apply ----------
  function apply(st0, i, act) {
    const st = clone(st0);
    if (act.a === 'watch') { st.players[i].watch = !!act.on; st.v++; return st; }
    if (act.a === 'pickwiz') {
      const p = st.players[i];
      if (st.status !== 'picking' || p.wiz) throw new Error('Already picked');
      if (!p.offers.includes(act.wiz)) throw new Error('Not one of your wizards');
      p.wiz = act.wiz; st.v++; maybeBegin(st); finish(st); return st;
    }
    if (st.status !== 'playing') throw new Error('Game is not running');
    if (act.a === 'force') { forceMove(st); finish(st); return st; }
    if (actor(st) !== i) throw new Error('Not your move');
    if (st.pending) respond(st, i, act); else turnAct(st, i, act);
    finish(st);
    return st;
  }
  function finish(st) {
    st.v = (st.v || 0) + 1;
    if (st.status !== 'playing') return;
    st.players.forEach((p, j) => { if (p.alive && p.wiz === 'vaina' && !p.hand.length) { drawTo(st, j, 1); } });
    if (st.pending) return;
    if (!st.players[st.turn].alive) advance(st);
  }

  function forceMove(st) {
    const i = actor(st); if (i < 0) return;
    log(st, `⏩ Auto-move for ${nm(st, i)}`);
    const pd = st.pending;
    if (!pd) { const p = st.players[i]; const lim = handLimit(st, i); while (p.hand.length > lim) toDiscard(st, p.hand.splice(rint(p.hand.length), 1)[0]); advance(st); return; }
    if (pd.guards && pd.guards.length) return respond(st, i, { a: 'pass' });
    if (pd.type === 'store') return respond(st, i, { a: 'pick', card: pd.cards[0] });
    if (pd.type === 'flamel') return respond(st, i, { a: 'return', card: pd.cards[0] });
    return respond(st, i, { a: 'take' });
  }

  // a single-target or multi-target attack
  function startShot(st, from, queue, need, mirrorable) {
    st.pending = { type: 'shot', from, queue: queue.slice(), need, base: need, tried: false, shifted: false, mirrorable };
    queue.forEach(t => bump(st.hist.atk, from, t));
    if (queue.length === 1) {
      const t = queue[0];
      st.pending.guards = othersFrom(st, from).filter(j => j !== t && st.players[j].hand.some(id => ct(st, id) === 'porti') && distance(st, j, t) <= weaponRange(st, j));
    } else st.pending.guards = [];
    prepHead(st);
  }
  // amulets block automatically when their owner becomes the current target
  function prepHead(st) {
    const pd = st.pending;
    while (pd && pd.type === 'shot' && pd.queue.length && (!pd.guards || !pd.guards.length)) {
      const t = pd.queue[0], am = hasEq(st, t, 'amuleto');
      if (!am) return;
      removeEq(st, t, am); toDiscard(st, am); pd.need--;
      log(st, `⌘ Amuleto de la Abuela protects ${nm(st, t)}`);
      if (pd.need <= 0) nextTarget(st); else return;
    }
  }
  function nextTarget(st) {
    const pd = st.pending;
    pd.queue.shift(); pd.need = pd.base; pd.tried = false; pd.shifted = false;
    if (!pd.queue.length) { st.pending = null; return; }
    prepHead(st);
  }

  function turnAct(st, i, act) {
    const p = st.players[i];
    if (act.a === 'end') {
      const disc = act.discard || [], lim = handLimit(st, i);
      if (p.hand.length - disc.length > lim) throw new Error(`Discard down to ${lim} cards`);
      disc.forEach(c => { removeFromHand(st, i, c); toDiscard(st, c); });
      if (disc.length) log(st, `${p.name} discards ${disc.length}`);
      advance(st); return;
    }
    if (act.a === 'ability') {
      if (p.wiz !== 'paracelsus') throw new Error('No ability');
      const [a, b] = act.cards || [];
      if (!a || !b || a === b) throw new Error('Pick 2 cards');
      if (p.life >= p.max) throw new Error('Already at full life');
      removeFromHand(st, i, a); removeFromHand(st, i, b); toDiscard(st, a); toDiscard(st, b);
      p.life++; log(st, `✦ Paracelsus brews a remedy (+1 life)`); return;
    }
    if (act.a !== 'play') throw new Error('Unknown action');
    const id = act.card; if (!p.hand.includes(id)) throw new Error('Card not in hand');
    const block = playBlock(st, i, id); if (block) throw new Error(block);
    let t = ct(st, id); if (t === 'nel' && p.wiz === 'kelley') t = 'zapazo';
    const tg = act.target;
    if (targetSpec(st, i, id) && !validTargets(st, i, id).includes(tg)) throw new Error('Invalid target');
    if (t === 'regalito') {
      const gift = (act.gift || []).filter((x, k, a) => a.indexOf(x) === k);
      if (gift.length < 1 || gift.length > 2 || gift.includes(id) || gift.some(g => !p.hand.includes(g))) throw new Error('Pick 1 or 2 other cards to give');
      removeFromHand(st, i, id); toDiscard(st, id);
      gift.forEach(g => { removeFromHand(st, i, g); st.players[tg].hand.push(g); });
      bump(st.hist.help, i, tg); log(st, `❒ ${p.name} gives ${nm(st, tg)} a Regalito (${gift.length} card${gift.length > 1 ? 's' : ''})`); return;
    }
    removeFromHand(st, i, id);
    const K = CARDS[ct(st, id)];
    if (K.kind === 'g') {
      if (t === 'bote') { st.players[tg].eq.push(id); bump(st.hist.atk, i, tg); log(st, `▦ ${p.name} throws ${nm(st, tg)} in El Bote`); return; }
      if (t === 'amuleto') { st.players[tg].eq.push(id); bump(st.hist.help, i, tg); log(st, `⌘ ${p.name} hangs Amuleto de la Abuela on ${nm(st, tg)}`); return; }
      if (K.weapon) { const old = p.eq.find(x => CARDS[ct(st, x)].weapon); if (old) { removeEq(st, i, old); toDiscard(st, old); } }
      p.eq.push(id); log(st, `${p.name} puts ${K.n} on the table`); return;
    }
    toDiscard(st, id);
    switch (t) {
      case 'zapazo': case 'zapazote': {
        st.shots++;
        if (act.golem) {
          if (p.wiz !== 'loew' || !combo(st, 'golem') || p.golem) throw new Error('No Gólem available');
          p.golem = true; log(st, `✦ EL GÓLEM! Rabbi Loew's golem smashes ${nm(st, tg)}. It can't be blocked.`);
          bump(st.hist.atk, i, tg); damage(st, tg, 1, i); return;
        }
        let need = (t === 'zapazote' ? 2 : 1) + (p.wiz === 'loew' ? 1 : 0);
        if (combo(st, 'camelot') && ((p.wiz === 'merlin' && W(st, tg) === 'morgan') || (p.wiz === 'morgan' && W(st, tg) === 'merlin'))) need++;
        log(st, `${K.g} ${p.name} → ${t === 'zapazote' ? 'Zapazote' : 'Zapazo'} at ${nm(st, tg)}${need > 1 ? ` (needs ${need} blocks)` : ''}`);
        startShot(st, i, [tg], need, t === 'zapazo'); return;
      }
      case 'dynamitos': log(st, `✹ ${p.name} lights LOS DYNAMITOS!`); startShot(st, i, othersFrom(st, i), 1, false); return;
      case 'plaga': log(st, `☄ ${p.name} lets loose a Plaga de Chamacos!`); st.pending = { type: 'plaga', from: i, queue: othersFrom(st, i) }; othersFrom(st, i).forEach(j => bump(st.hist.atk, i, j)); return;
      case 'mano': log(st, `⚔ ${p.name} challenges ${nm(st, tg)}: Mano a Mano!`); bump(st.hist.atk, i, tg); st.pending = { type: 'duel', from: i, a: i, b: tg, who: tg }; return;
      case 'salsa': log(st, `♨ ${p.name} serves Salsa del Diablo to ${nm(st, tg)}`); bump(st.hist.atk, i, tg); st.pending = { type: 'salsa', from: i, who: tg }; return;
      case 'mezcalito': {
        const to = tg != null ? tg : i; heal(st, to, mezAmt(st, to));
        if (to !== i) { bump(st.hist.help, i, to); log(st, `♁ La Curandera pours ${nm(st, to)} a Mezcalito`); } else log(st, `♁ ${p.name} sips a Mezcalito`); return;
      }
      case 'casa': aliveIdx(st).forEach(j => heal(st, j, 1)); log(st, `✺ ${p.name}: ¡La Casa Invita! Everyone +1 life`); return;
      case 'salud': heal(st, i, 1); heal(st, tg, 1); bump(st.hist.help, i, tg); log(st, `⚭ ${p.name} and ${nm(st, tg)}: ¡Salud! Both +1 life`); return;
      case 'otra': drawTo(st, i, 2); log(st, `${p.name}: ¡Otra Ronda! (+2 cards)`); return;
      case 'libro': drawTo(st, i, 3); log(st, `${p.name} opens El Libro Prohibido (+3 cards)`); return;
      case 'unas': case 'abracadios': {
        const q = st.players[tg]; let got;
        if (act.pick && act.pick !== 'hand' && q.eq.includes(act.pick)) { got = act.pick; removeEq(st, tg, got); }
        else if (q.hand.length) got = q.hand.splice(rint(q.hand.length), 1)[0];
        else { got = q.eq[0]; removeEq(st, tg, got); }
        bump(st.hist.atk, i, tg);
        if (t === 'unas') { p.hand.push(got); log(st, `✂ ${p.name} uses Uñas Largas on ${nm(st, tg)}`); }
        else { toDiscard(st, got); log(st, `✧ Abracadiós! ${nm(st, tg)}'s ${cn(st, got)} vanishes`); }
        return;
      }
      case 'cambiazo': {
        const q = st.players[tg];
        const a = p.hand.splice(rint(p.hand.length), 1)[0], b = q.hand.splice(rint(q.hand.length), 1)[0];
        p.hand.push(b); q.hand.push(a); log(st, `⇄ ${p.name} pulls El Cambiazo on ${nm(st, tg)}`); return;
      }
      case 'botanas': {
        const order = [i].concat(othersFrom(st, i));
        const cards = []; order.forEach(() => { const c = drawCard(st); if (c) cards.push(c); });
        log(st, `❖ ${p.name} puts out Botanas`);
        st.pending = { type: 'store', from: i, queue: order.slice(0, cards.length), cards }; return;
      }
    }
  }

  function respond(st, i, act) {
    const pd = st.pending, p = st.players[i];
    const isT = (id, ts) => ts.includes(ct(st, id));
    const shotCards = p.wiz === 'kelley' ? ['zapazo', 'nel'] : ['zapazo'];
    const blockCards = p.wiz === 'kelley' ? ['nel', 'zapazo'] : ['nel'];
    if (pd.type === 'shot') {
      if (pd.guards && pd.guards.length) {
        const t = pd.queue[0];
        if (act.a === 'guard') {
          if (!p.hand.includes(act.card) || ct(st, act.card) !== 'porti') throw new Error('Need ¡Por Ti, Compadre!');
          removeFromHand(st, i, act.card); toDiscard(st, act.card); pd.need--;
          bump(st.hist.help, i, t); log(st, `⛨ ${p.name}: ¡Por Ti, Compadre! Blocks for ${nm(st, t)}`);
          pd.guards.shift();
          if (pd.need <= 0) { pd.guards = []; nextTarget(st); } else prepHead(st);
        } else if (act.a === 'pass') { pd.guards.shift(); prepHead(st); }
        else throw new Error('?');
        return;
      }
      if (act.a === 'card') {
        if (!p.hand.includes(act.card) || !isT(act.card, blockCards)) throw new Error('Need ¡Nel Pastel!');
        removeFromHand(st, i, act.card); toDiscard(st, act.card); pd.need--; log(st, `✕ ${p.name}: ¡Nel Pastel!`);
      } else if (act.a === 'mirror') {
        if (!pd.mirrorable) throw new Error('Espejito only works on a Zapazo');
        if (!p.hand.includes(act.card) || ct(st, act.card) !== 'espejito') throw new Error('Need Espejito');
        const j = act.target;
        if (j == null || j === i || !st.players[j] || !st.players[j].alive || distance(st, i, j) > weaponRange(st, i)) throw new Error('Target must be in your range');
        removeFromHand(st, i, act.card); toDiscard(st, act.card);
        log(st, `◐ Espejito, Espejito! ${p.name} bounces the Zapazo to ${nm(st, j)}`);
        startShot(st, i, [j], 1, true); return;
      } else if (act.a === 'poncho') {
        if (!hasEq(st, i, 'poncho') || pd.tried) throw new Error('Cannot');
        pd.tried = true;
        if (check(st, i, c => c.s === 'h', 'Poncho Invisible')) { pd.need--; log(st, `◬ The Poncho Invisible hides ${p.name}`); }
      } else if (act.a === 'shift') {
        if (p.wiz !== 'nahual' || pd.shifted) throw new Error('Cannot');
        pd.shifted = true; const black = combo(st, 'mexicana');
        if (check(st, i, c => c.s === 'c' || (black && c.s === 's'), 'shapeshifting')) { pd.need = 0; log(st, `✦ El Nahual turns into a jaguar. The attack misses!`); }
      } else if (act.a === 'take') {
        pd.need = 0; const from = pd.from; damage(st, i, 1, from);
        if (st.status !== 'playing') return;
        if (p.alive) log(st, `✱ ${p.name} is hit`);
      } else throw new Error('?');
      if (st.pending !== pd) return;
      if (pd.queue[0] !== i) { // the target died and was removed from the queue
        pd.need = pd.base; pd.tried = false; pd.shifted = false;
        if (!pd.queue.length) st.pending = null; else prepHead(st);
      } else if (pd.need <= 0) nextTarget(st);
      return;
    }
    if (pd.type === 'plaga') {
      if (act.a === 'card') {
        if (!p.hand.includes(act.card) || !isT(act.card, shotCards)) throw new Error('Need a Zapazo');
        removeFromHand(st, i, act.card); toDiscard(st, act.card); log(st, `${p.name} zaps the chamacos away`);
      } else if (act.a === 'take') { damage(st, i, 1, pd.from); if (st.status !== 'playing') return; if (p.alive) log(st, `☄ The chamacos trample ${p.name}`); }
      else throw new Error('?');
      if (st.pending === pd) { pd.queue = pd.queue.filter(j => j !== i); if (!pd.queue.length) st.pending = null; }
      return;
    }
    if (pd.type === 'duel') {
      const other = i === pd.a ? pd.b : pd.a;
      if (act.a === 'card') {
        if (!p.hand.includes(act.card) || !isT(act.card, shotCards)) throw new Error('Need a Zapazo');
        removeFromHand(st, i, act.card); toDiscard(st, act.card); log(st, `⚔ ${p.name} zaps back`); pd.who = other; return;
      } else if (act.a === 'take') { st.pending = null; log(st, `⚔ ${p.name} loses the duel`); damage(st, i, 1, other); return; }
      throw new Error('?');
    }
    if (pd.type === 'salsa') {
      if (act.a === 'discard2') {
        const [a, b] = act.cards || [];
        if (!a || !b || a === b || !p.hand.includes(a) || !p.hand.includes(b)) throw new Error('Pick 2 cards');
        removeFromHand(st, i, a); removeFromHand(st, i, b); toDiscard(st, a); toDiscard(st, b);
        log(st, `♨ ${p.name} throws away 2 cards to cool down`); st.pending = null; return;
      } else if (act.a === 'take') { st.pending = null; log(st, `♨ ${p.name} eats the salsa (−1)`); damage(st, i, 1, pd.from); return; }
      throw new Error('?');
    }
    if (pd.type === 'store') {
      if (act.a !== 'pick' || !pd.cards.includes(act.card)) throw new Error('Pick a card');
      pd.cards.splice(pd.cards.indexOf(act.card), 1); p.hand.push(act.card);
      log(st, `❖ ${p.name} grabs ${cn(st, act.card)}`);
      pd.queue.shift();
      if (!pd.queue.length || !pd.cards.length) { pd.cards.forEach(c => toDiscard(st, c)); st.pending = null; }
      return;
    }
    if (pd.type === 'flamel') {
      if (act.a !== 'return' || !pd.cards.includes(act.card) || !p.hand.includes(act.card)) throw new Error('Pick one of the new cards to put back');
      removeFromHand(st, i, act.card); st.deck.push(act.card);
      log(st, `✦ Flamel puts a card back on the deck`); st.pending = null; return;
    }
  }

  // options for whoever must respond now (UI and bots)
  function responseOptions(st, i) {
    const pd = st.pending; if (!pd || actor(st) !== i) return null;
    const p = st.players[i];
    const cardsOf = ts => p.hand.filter(id => ts.includes(ct(st, id)));
    if (pd.type === 'shot') {
      const t = pd.queue[0];
      if (pd.guards && pd.guards.length) return { kind: 'guard', prompt: `${nm(st, pd.from)} attacks ${nm(st, t)}. Block it for them with ¡Por Ti, Compadre!?`, guard: cardsOf(['porti']), pass: true };
      return { kind: 'shot', prompt: `${nm(st, pd.from)} attacks you!${pd.need > 1 ? ` (${pd.need} blocks needed)` : ''}`, cards: cardsOf(p.wiz === 'kelley' ? ['nel', 'zapazo'] : ['nel']), mirror: pd.mirrorable ? cardsOf(['espejito']) : [], poncho: !!hasEq(st, i, 'poncho') && !pd.tried, shift: p.wiz === 'nahual' && !pd.shifted, take: 'Take the hit (−1)' };
    }
    if (pd.type === 'plaga') return { kind: 'plaga', prompt: 'A plague of chamacos! Discard a Zapazo or lose 1 life.', cards: cardsOf(p.wiz === 'kelley' ? ['zapazo', 'nel'] : ['zapazo']), take: 'Get trampled (−1)' };
    if (pd.type === 'duel') return { kind: 'duel', prompt: `Mano a Mano vs ${nm(st, i === pd.a ? pd.b : pd.a)}! Discard a Zapazo?`, cards: cardsOf(p.wiz === 'kelley' ? ['zapazo', 'nel'] : ['zapazo']), take: 'Give up (−1)' };
    if (pd.type === 'salsa') return { kind: 'salsa', prompt: `${nm(st, pd.from)} served you Salsa del Diablo! Discard 2 cards or lose 1 life.`, discard2: p.hand.length >= 2, take: 'Eat it (−1)' };
    if (pd.type === 'store') return { kind: 'store', prompt: 'Botanas: grab one card', store: pd.cards };
    if (pd.type === 'flamel') return { kind: 'flamel', prompt: 'Flamel: put one of your 3 new cards back on the deck', flamel: pd.cards };
    return null;
  }

  // who may see whose hand: yourself, and living teammates who allow it once you are dead
  function teamOf(st, i) { return ROLES[st.players[i].role].team; }
  function canSeeHand(st, viewer, j) {
    if (viewer === j) return true;
    if (st.status === 'over') return false;
    const v = st.players[viewer], q = st.players[j];
    if (!v || v.alive || !q.alive || !q.watch) return false;
    const tv = teamOf(st, viewer);
    return tv !== 'lobo' && tv === teamOf(st, j);
  }

  const API = { init, newGame, apply, actor, validTargets, targetSpec, playBlock, isShot, distance, weaponRange, shotLimit, handLimit, responseOptions, setRng, aliveIdx, suitSym, rankStr, combo, canSeeHand, teamOf, get D() { return D; } };
  if (typeof module !== 'undefined') module.exports = API; else root.WE = API;
})(this);
