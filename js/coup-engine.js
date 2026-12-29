import {
  BANK_TOTAL_COINS,
  INITIAL_PLAYER_COINS,
  TIMERS,
  getDeckRoles,
  getCopiesPerRole,
  getRoleName,
  getPartyLabel
} from "./coup-data.js";

export function toArray(val) {
  if (Array.isArray(val)) return val.slice();
  if (val && typeof val === "object") {
    return Object.keys(val)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => val[k]);
  }
  return [];
}

export function shuffleDeck(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function addLog(game, text) {
  const logs = toArray(game.logs);
  logs.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text });
  game.logs = logs.slice(-30);
}

function getAliveUids(game) {
  return toArray(game.order).filter((uid) => game.players?.[uid]?.alive);
}

function pName(game, uid) {
  return game.players?.[uid]?.name || "Pemain";
}

function takeFromBank(game, amount) {
  const available = Math.max(0, Number(game.bank) || 0);
  const taken = Math.min(amount, available);
  game.bank = available - taken;
  return taken;
}

function payToBank(game, player, amount) {
  player.coins -= amount;
  game.bank = (Number(game.bank) || 0) + amount;
}

function payToApbn(game, player, amount) {
  player.coins -= amount;
  game.apbn = (Number(game.apbn) || 0) + amount;
}

function syncDeckCount(game, deck) {
  game.deckCount = Array.isArray(deck) ? deck.length : 0;
}

export function hasOppositeParty(game, actorUid) {
  if (!game.expansion) return false;
  const actorParty = game.players?.[actorUid]?.party;
  return getAliveUids(game).some((uid) => uid !== actorUid && game.players[uid]?.party !== actorParty);
}

// Target untuk Suap, Petrus, Pungli (terkena batas satu partai saat Expansion)
export function getValidTargets(game, actorUid, { requireCoins = false } = {}) {
  const aliveOthers = getAliveUids(game).filter((uid) => uid !== actorUid);
  let candidates = aliveOthers;

  if (game.expansion && hasOppositeParty(game, actorUid)) {
    const actorParty = game.players[actorUid]?.party;
    candidates = aliveOthers.filter((uid) => game.players[uid]?.party !== actorParty);
  }

  if (requireCoins) {
    candidates = candidates.filter((uid) => (game.players[uid]?.coins || 0) > 0);
  }
  return candidates;
}

// Target bebas (Antek-Antek Lawan, Kepo, Jilat Lawan)
export function getAnyOtherTargets(game, actorUid) {
  return getAliveUids(game).filter((uid) => uid !== actorUid);
}

export function getChallengeResponders(game) {
  if (!game.pending?.actorUid) return [];
  return getAliveUids(game).filter((uid) => uid !== game.pending.actorUid);
}

export function getBlockResponders(game) {
  if (!game.pending) return [];
  if (game.pending.action === "korupsi") {
    const actorUid = game.pending.actorUid;
    const actorParty = game.players[actorUid]?.party;
    const enforceParty = game.expansion && hasOppositeParty(game, actorUid);
    return getAliveUids(game).filter((uid) => {
      if (uid === actorUid) return false;
      if (enforceParty && game.players[uid]?.party === actorParty) return false;
      return true;
    });
  }
  if (
    (game.pending.action === "pungli" || game.pending.action === "petrus") &&
    game.pending.targetUid &&
    game.players[game.pending.targetUid]?.alive
  ) {
    return [game.pending.targetUid];
  }
  return [];
}

export function getBlockChallengeResponders(game) {
  const blockerUid = game.pending?.block?.blockerUid;
  if (!blockerUid) return [];
  return getAliveUids(game).filter((uid) => uid !== blockerUid);
}

export function getAllowedBlockRoles(game) {
  if (!game.pending) return [];
  if (game.pending.action === "korupsi") return ["admin"];
  if (game.pending.action === "petrus") return ["limbat"];
  if (game.pending.action === "pungli") {
    return ["mafia", game.expansion ? "cepu" : "ambatukam"];
  }
  return [];
}

function assignBalancedParties(count) {
  const list = [];
  for (let i = 0; i < count; i++) {
    list.push(i % 2 === 0 ? "pdi" : "gerinda");
  }
  return shuffleDeck(list);
}

export function createInitialGameState({ matchId, playersEntries, hasExpansion }) {
  const order = playersEntries.map(([uid]) => uid);
  const roles = getDeckRoles(hasExpansion);
  const copies = getCopiesPerRole(order.length);

  let deck = [];
  roles.forEach((role) => {
    for (let i = 0; i < copies; i++) deck.push(role);
  });
  deck = shuffleDeck(deck);

  const parties = hasExpansion ? assignBalancedParties(order.length) : [];
  const players = {};
  const privateMap = {};

  playersEntries.forEach(([uid, p], idx) => {
    const hand = [deck.pop(), deck.pop()];
    players[uid] = {
      name: p.name || "Pemain",
      color: p.color || "#8c3b2b",
      coins: INITIAL_PLAYER_COINS,
      alive: true,
      liveCount: hand.length,
      revealed: [],
      party: hasExpansion ? parties[idx] : null
    };
    privateMap[uid] = {
      hand,
      exchangePool: null,
      examineCard: null
    };
  });

  const bankStart = Math.max(0, BANK_TOTAL_COINS - order.length * INITIAL_PLAYER_COINS);

  const game = {
    matchId: String(matchId),
    expansion: Boolean(hasExpansion),
    copiesPerRole: copies,
    phase: "turn_start",
    turnUid: order[0],
    turnNumber: 1,
    bank: bankStart,
    apbn: 0,
    deckCount: deck.length,
    order,
    players,
    pending: null,
    responses: {},
    loss: null,
    winnerUid: null,
    deadlineAt: Date.now() + TIMERS.TURN_MS,
    logs: []
  };

  addLog(
    game,
    `Permainan dimulai (${hasExpansion ? "Coup Expansion" : "Coup"} • ${order.length} pemain • ${copies} kartu/karakter). Giliran ${pName(game, order[0])}.`
  );

  return { game, deck, privateMap };
}

function checkWinner(game) {
  const alive = getAliveUids(game);
  if (alive.length <= 1) {
    game.phase = "game_over";
    game.winnerUid = alive[0] || null;
    game.pending = null;
    game.loss = null;
    game.responses = {};
    game.deadlineAt = null;
    if (game.winnerUid) {
      addLog(game, `🏆 ${pName(game, game.winnerUid)} memenangkan permainan!`);
    }
    return true;
  }
  return false;
}

function advanceTurn(game, deck) {
  if (deck) syncDeckCount(game, deck);
  if (checkWinner(game)) return;

  const order = toArray(game.order);
  const currentIdx = order.indexOf(game.turnUid);
  let nextUid = order[0];

  for (let step = 1; step <= order.length; step++) {
    const candidate = order[(currentIdx + step) % order.length];
    if (game.players[candidate]?.alive) {
      nextUid = candidate;
      break;
    }
  }

  game.turnUid = nextUid;
  game.turnNumber = (game.turnNumber || 1) + 1;
  game.phase = "turn_start";
  game.pending = null;
  game.loss = null;
  game.responses = {};
  game.deadlineAt = Date.now() + TIMERS.TURN_MS;
}

function swapCardAtIndex(privateMap, deck, uid, idx) {
  const hand = toArray(privateMap[uid]?.hand);
  if (idx < 0 || idx >= hand.length) return deck;
  const oldRole = hand[idx];
  let nextDeck = deck.slice();

  if (nextDeck.length > 0) {
    nextDeck = shuffleDeck(nextDeck);
    const replacement = nextDeck.pop();
    nextDeck.push(oldRole);
    nextDeck = shuffleDeck(nextDeck);
    hand[idx] = replacement;
  }
  privateMap[uid].hand = hand;
  return nextDeck;
}

function swapRoleInHand(privateMap, deck, uid, role) {
  const hand = toArray(privateMap[uid]?.hand);
  const idx = hand.indexOf(role);
  if (idx === -1) return deck;
  return swapCardAtIndex(privateMap, deck, uid, idx);
}

function revealCardFromHand(game, privateMap, uid, cardIndex, reason) {
  const hand = toArray(privateMap[uid]?.hand);
  if (hand.length === 0) return;

  const safeIdx = cardIndex >= 0 && cardIndex < hand.length ? cardIndex : 0;
  const [lostRole] = hand.splice(safeIdx, 1);
  privateMap[uid].hand = hand;

  const revealed = toArray(game.players[uid].revealed);
  revealed.push(lostRole);
  game.players[uid].revealed = revealed;
  game.players[uid].liveCount = hand.length;

  addLog(game, `${pName(game, uid)} membuka ${getRoleName(lostRole)}${reason ? ` (${reason})` : ""}.`);

  if (hand.length === 0) {
    game.players[uid].alive = false;
    const leftover = game.players[uid].coins || 0;
    if (leftover > 0) {
      game.bank = (Number(game.bank) || 0) + leftover;
      game.players[uid].coins = 0;
      addLog(game, `💀 ${pName(game, uid)} kalah! ${leftover} koin kembali ke Bank.`);
    } else {
      addLog(game, `💀 ${pName(game, uid)} kalah!`);
    }
  }
}

function enterBlockWindow(game, stateCtx) {
  const responders = getBlockResponders(game);
  if (responders.length === 0) {
    return resolvePendingAction(game, stateCtx);
  }
  game.phase = "block_window";
  game.responses = {};
  game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
}

function enterChooseLoss(game, stateCtx, targetUid, reason, afterLoss) {
  const hand = toArray(stateCtx.privateMap[targetUid]?.hand);
  if (!game.players[targetUid]?.alive || hand.length === 0) {
    return runAfterLoss(game, stateCtx, afterLoss);
  }

  if (hand.length === 1) {
    revealCardFromHand(game, stateCtx.privateMap, targetUid, 0, reason);
    stateCtx.dirtyPrivateUids.add(targetUid);
    if (checkWinner(game)) return;
    return runAfterLoss(game, stateCtx, afterLoss);
  }

  game.phase = "choose_loss";
  game.loss = { targetUid, reason, afterLoss };
  game.responses = {};
  game.deadlineAt = Date.now() + TIMERS.CHOICE_MS;
}

function runAfterLoss(game, stateCtx, afterLoss) {
  game.loss = null;
  if (checkWinner(game)) return;

  const step = afterLoss?.step || "next_turn";
  if (step === "next_turn") {
    return advanceTurn(game, stateCtx.deck);
  }
  if (step === "resolve_action") {
    return resolvePendingAction(game, stateCtx);
  }
  if (step === "post_action_challenge") {
    const act = game.pending?.action;
    if (act === "pungli" || act === "petrus") {
      if (!game.players[game.pending.targetUid]?.alive) {
        return advanceTurn(game, stateCtx.deck);
      }
      return enterBlockWindow(game, stateCtx);
    }
    return resolvePendingAction(game, stateCtx);
  }
  return advanceTurn(game, stateCtx.deck);
}

function resolvePendingAction(game, stateCtx) {
  const pending = game.pending;
  if (!pending) return advanceTurn(game, stateCtx.deck);

  const actorUid = pending.actorUid;
  const targetUid = pending.targetUid;
  const actor = game.players[actorUid];
  const target = targetUid ? game.players[targetUid] : null;

  switch (pending.action) {
    case "korupsi": {
      const gained = takeFromBank(game, 2);
      actor.coins += gained;
      addLog(game, `${pName(game, actorUid)} berhasil Korupsi (+${gained} koin).`);
      return advanceTurn(game, stateCtx.deck);
    }

    case "suntikan_dana": {
      const gained = takeFromBank(game, 3);
      actor.coins += gained;
      addLog(game, `${pName(game, actorUid)} mendapat Suntikan Dana (+${gained} koin).`);
      return advanceTurn(game, stateCtx.deck);
    }

    case "pungli": {
      if (!target || !target.alive) return advanceTurn(game, stateCtx.deck);
      const stolen = Math.min(2, target.coins);
      target.coins -= stolen;
      actor.coins += stolen;
      addLog(game, `${pName(game, actorUid)} memungli ${stolen} koin dari ${pName(game, targetUid)}.`);
      return advanceTurn(game, stateCtx.deck);
    }

    case "petrus":
      if (!target || !target.alive) return advanceTurn(game, stateCtx.deck);
      return enterChooseLoss(game, stateCtx, targetUid, "terkena Petrus", { step: "next_turn" });

    case "shuffle_kabinet":
    case "shuffle_menteri": {
      const drawCount = pending.action === "shuffle_menteri" ? 1 : 2;
      const hand = toArray(stateCtx.privateMap[actorUid]?.hand);
      const pool = hand.slice();
      for (let i = 0; i < drawCount; i++) {
        if (stateCtx.deck.length > 0) pool.push(stateCtx.deck.pop());
      }
      stateCtx.privateMap[actorUid].exchangePool = pool;
      stateCtx.dirtyPrivateUids.add(actorUid);
      stateCtx.deckDirty = true;
      syncDeckCount(game, stateCtx.deck);

      game.phase = "exchange_choose";
      game.deadlineAt = Date.now() + TIMERS.CHOICE_MS;
      addLog(game, `${pName(game, actorUid)} sedang menukar kartu dari Deck.`);
      return;
    }

    case "kepo": {
      if (!target || !target.alive) return advanceTurn(game, stateCtx.deck);
      const targetHand = toArray(stateCtx.privateMap[targetUid]?.hand);
      if (targetHand.length === 0) return advanceTurn(game, stateCtx.deck);

      if (targetHand.length === 1) {
        stateCtx.privateMap[actorUid].examineCard = {
          targetUid,
          role: targetHand[0],
          cardIndex: 0
        };
        stateCtx.dirtyPrivateUids.add(actorUid);
        game.phase = "examine_decide";
        game.deadlineAt = Date.now() + TIMERS.CHOICE_MS;
        addLog(game, `${pName(game, actorUid)} melihat kartu ${pName(game, targetUid)}.`);
        return;
      }

      game.phase = "examine_target_choose";
      game.deadlineAt = Date.now() + TIMERS.CHOICE_MS;
      addLog(game, `${pName(game, targetUid)} memilih 1 kartu untuk diperlihatkan ke ${pName(game, actorUid)}.`);
      return;
    }

    case "proyek": {
      const amt = Number(game.apbn) || 0;
      actor.coins += amt;
      game.apbn = 0;
      addLog(game, `${pName(game, actorUid)} mengambil ${amt} koin dari APBN (Proyek).`);
      return advanceTurn(game, stateCtx.deck);
    }

    default:
      return advanceTurn(game, stateCtx.deck);
  }
}

export function processCommand(rawGame, rawDeck, rawPrivateMap, senderUid, type, payload = {}) {
  const game = JSON.parse(JSON.stringify(rawGame));
  const deck = toArray(rawDeck);
  const privateMap = JSON.parse(JSON.stringify(rawPrivateMap || {}));
  const stateCtx = { deck, privateMap, dirtyPrivateUids: new Set(), deckDirty: false };

  let changed = false;
  const sender = game.players?.[senderUid];
  if (!sender || !sender.alive || game.phase === "game_over") {
    return { changed: false };
  }

  // ==================== AKSI GILIRAN ====================
  if (type === "action" && game.phase === "turn_start" && senderUid === game.turnUid) {
    const action = payload.action;
    const targetUid = payload.targetUid || null;
    const mustSuap = sender.coins >= 10;

    if (mustSuap && action !== "suap") return { changed: false };

    if (action === "pajak") {
      const gained = takeFromBank(game, 1);
      sender.coins += gained;
      addLog(game, `${pName(game, senderUid)} mengambil Pajak (+${gained} koin).`);
      advanceTurn(game, stateCtx.deck);
      changed = true;
    } else if (action === "korupsi") {
      if ((Number(game.bank) || 0) <= 0) return { changed: false };
      game.pending = { action: "korupsi", actorUid: senderUid, targetUid: null, claimedRole: null, costPaid: 0 };
      addLog(game, `${pName(game, senderUid)} mengajukan Korupsi (+2 koin).`);
      enterBlockWindow(game, stateCtx);
      changed = true;
    } else if (action === "suap") {
      const valid = getValidTargets(game, senderUid);
      if (sender.coins < 7 || !valid.includes(targetUid)) return { changed: false };
      payToBank(game, sender, 7);
      addLog(game, `${pName(game, senderUid)} melakukan Suap kepada ${pName(game, targetUid)}!`);
      enterChooseLoss(game, stateCtx, targetUid, "terkena Suap", { step: "next_turn" });
      changed = true;
    } else if (action === "antek_self") {
      if (sender.coins < 1) return { changed: false };
      payToBank(game, sender, 1);
      const hand = toArray(stateCtx.privateMap[senderUid]?.hand);
      if (hand.length <= 1) {
        stateCtx.deck = swapCardAtIndex(stateCtx.privateMap, stateCtx.deck, senderUid, 0);
        stateCtx.dirtyPrivateUids.add(senderUid);
        stateCtx.deckDirty = true;
        addLog(game, `${pName(game, senderUid)} memakai Antek-Antek (1 koin) dan mengganti 1 kartunya.`);
        advanceTurn(game, stateCtx.deck);
      } else {
        game.pending = { action: "antek_self", actorUid: senderUid, targetUid: senderUid };
        game.phase = "antek_choose_self";
        game.deadlineAt = Date.now() + TIMERS.CHOICE_MS;
        addLog(game, `${pName(game, senderUid)} memakai Antek-Antek (1 koin) dan memilih kartunya yang diganti.`);
      }
      changed = true;
    } else if (action === "antek_other") {
      const valid = getAnyOtherTargets(game, senderUid);
      if (sender.coins < 2 || !valid.includes(targetUid)) return { changed: false };
      payToBank(game, sender, 2);
      const targetHand = toArray(stateCtx.privateMap[targetUid]?.hand);
      if (targetHand.length <= 1) {
        stateCtx.deck = swapCardAtIndex(stateCtx.privateMap, stateCtx.deck, targetUid, 0);
        stateCtx.dirtyPrivateUids.add(targetUid);
        stateCtx.deckDirty = true;
        addLog(game, `${pName(game, senderUid)} memakai Antek-Antek (2 koin) untuk mengganti kartu ${pName(game, targetUid)}.`);
        advanceTurn(game, stateCtx.deck);
      } else {
        game.pending = { action: "antek_other", actorUid: senderUid, targetUid };
        game.phase = "antek_choose_other";
        game.deadlineAt = Date.now() + TIMERS.CHOICE_MS;
        addLog(game, `${pName(game, senderUid)} memakai Antek-Antek (2 koin) ke ${pName(game, targetUid)}!`);
      }
      changed = true;
    } else if (action === "suntikan_dana") {
      if ((Number(game.bank) || 0) <= 0) return { changed: false };
      game.pending = { action: "suntikan_dana", actorUid: senderUid, targetUid: null, claimedRole: "admin", costPaid: 0 };
      game.phase = "challenge_window";
      game.responses = {};
      game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
      addLog(game, `${pName(game, senderUid)} klaim Admin — Suntikan Dana (+3 koin).`);
      changed = true;
    } else if (action === "petrus") {
      const valid = getValidTargets(game, senderUid);
      if (sender.coins < 3 || !valid.includes(targetUid)) return { changed: false };
      payToBank(game, sender, 3);
      game.pending = { action: "petrus", actorUid: senderUid, targetUid, claimedRole: "agen", costPaid: 3 };
      game.phase = "challenge_window";
      game.responses = {};
      game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
      addLog(game, `${pName(game, senderUid)} klaim Agen — Petrus kepada ${pName(game, targetUid)}!`);
      changed = true;
    } else if (action === "pungli") {
      const valid = getValidTargets(game, senderUid, { requireCoins: true });
      if (!valid.includes(targetUid)) return { changed: false };
      game.pending = { action: "pungli", actorUid: senderUid, targetUid, claimedRole: "mafia", costPaid: 0 };
      game.phase = "challenge_window";
      game.responses = {};
      game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
      addLog(game, `${pName(game, senderUid)} klaim Mafia — Pungli kepada ${pName(game, targetUid)}.`);
      changed = true;
    } else if (action === "shuffle_kabinet" && !game.expansion) {
      game.pending = { action: "shuffle_kabinet", actorUid: senderUid, targetUid: null, claimedRole: "ambatukam", costPaid: 0 };
      game.phase = "challenge_window";
      game.responses = {};
      game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
      addLog(game, `${pName(game, senderUid)} klaim Ambatukam — Shuffle Kabinet.`);
      changed = true;
    } else if (action === "shuffle_menteri" && game.expansion) {
      game.pending = { action: "shuffle_menteri", actorUid: senderUid, targetUid: null, claimedRole: "cepu", costPaid: 0 };
      game.phase = "challenge_window";
      game.responses = {};
      game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
      addLog(game, `${pName(game, senderUid)} klaim Cepu — Shuffle Menteri.`);
      changed = true;
    } else if (action === "kepo" && game.expansion) {
      const valid = getAnyOtherTargets(game, senderUid);
      if (!valid.includes(targetUid)) return { changed: false };
      game.pending = { action: "kepo", actorUid: senderUid, targetUid, claimedRole: "cepu", costPaid: 0 };
      game.phase = "challenge_window";
      game.responses = {};
      game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
      addLog(game, `${pName(game, senderUid)} klaim Cepu — Kepo kepada ${pName(game, targetUid)}.`);
      changed = true;
    } else if (action === "jilat_self" && game.expansion) {
      if (sender.coins < 1) return { changed: false };
      payToApbn(game, sender, 1);
      sender.party = sender.party === "pdi" ? "gerinda" : "pdi";
      addLog(game, `${pName(game, senderUid)} Jilat Diri (1 koin → APBN) & pindah ke ${getPartyLabel(sender.party)}.`);
      advanceTurn(game, stateCtx.deck);
      changed = true;
    } else if (action === "jilat_other" && game.expansion) {
      const valid = getAnyOtherTargets(game, senderUid);
      if (sender.coins < 2 || !valid.includes(targetUid)) return { changed: false };
      payToApbn(game, sender, 2);
      const target = game.players[targetUid];
      target.party = target.party === "pdi" ? "gerinda" : "pdi";
      addLog(game, `${pName(game, senderUid)} Jilat ${pName(game, targetUid)} (2 koin → APBN) ke ${getPartyLabel(target.party)}.`);
      advanceTurn(game, stateCtx.deck);
      changed = true;
    } else if (action === "proyek" && game.expansion) {
      if ((Number(game.apbn) || 0) <= 0) return { changed: false };
      game.pending = {
        action: "proyek",
        actorUid: senderUid,
        targetUid: null,
        claimedRole: "admin",
        isReverseClaim: true,
        costPaid: 0
      };
      game.phase = "challenge_window";
      game.responses = {};
      game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
      addLog(game, `${pName(game, senderUid)} mengajukan Proyek (${game.apbn} koin APBN) & menyatakan TIDAK punya Admin.`);
      changed = true;
    }
  }
  // ==================== ANTEK-ANTEK PILIH KARTU ====================
  else if (
    type === "antek_pick" &&
    (game.phase === "antek_choose_self" || game.phase === "antek_choose_other") &&
    senderUid === game.pending?.actorUid
  ) {
    const targetUid = game.pending.targetUid;
    const targetHand = toArray(stateCtx.privateMap[targetUid]?.hand);
    const idx = Number(payload.cardIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= targetHand.length) return { changed: false };

    stateCtx.deck = swapCardAtIndex(stateCtx.privateMap, stateCtx.deck, targetUid, idx);
    stateCtx.dirtyPrivateUids.add(targetUid);
    stateCtx.deckDirty = true;

    if (game.phase === "antek_choose_self") {
      addLog(game, `${pName(game, senderUid)} mengganti 1 kartunya lewat Antek-Antek.`);
    } else {
      addLog(game, `${pName(game, senderUid)} mengganti Kartu #${idx + 1} milik ${pName(game, targetUid)} lewat Antek-Antek.`);
    }
    advanceTurn(game, stateCtx.deck);
    changed = true;
  }
  // ==================== TUDUH / LEWATI AKSI ====================
  else if (type === "pass" && game.phase === "challenge_window") {
    const eligible = getChallengeResponders(game);
    if (!eligible.includes(senderUid)) return { changed: false };
    game.responses = game.responses || {};
    if (game.responses[senderUid] === "pass") return { changed: false };
    game.responses[senderUid] = "pass";
    changed = true;

    if (eligible.every((uid) => game.responses[uid] === "pass")) {
      const act = game.pending.action;
      if (act === "pungli" || act === "petrus") {
        enterBlockWindow(game, stateCtx);
      } else {
        resolvePendingAction(game, stateCtx);
      }
    }
  } else if (type === "challenge" && game.phase === "challenge_window") {
    const eligible = getChallengeResponders(game);
    if (!eligible.includes(senderUid)) return { changed: false };
    const { actorUid, claimedRole, isReverseClaim, costPaid } = game.pending;
    const actorHand = toArray(stateCtx.privateMap[actorUid]?.hand);

    if (isReverseClaim) {
      const hasAdmin = actorHand.includes("admin");
      if (hasAdmin) {
        addLog(game, `❗ ${pName(game, senderUid)} menuduh Proyek — BENAR! ${pName(game, actorUid)} ternyata punya Admin.`);
        enterChooseLoss(game, stateCtx, actorUid, "ketahuan punya Admin saat Proyek", { step: "next_turn" });
      } else {
        const count = actorHand.length;
        stateCtx.deck = shuffleDeck(stateCtx.deck.concat(actorHand));
        const newHand = [];
        for (let i = 0; i < count; i++) newHand.push(stateCtx.deck.pop());
        stateCtx.privateMap[actorUid].hand = newHand;
        stateCtx.dirtyPrivateUids.add(actorUid);
        stateCtx.deckDirty = true;

        addLog(game, `❗ ${pName(game, senderUid)} menuduh Proyek — SALAH! ${pName(game, actorUid)} tidak punya Admin (kartu diganti baru).`);
        enterChooseLoss(game, stateCtx, senderUid, "salah menuduh Proyek", { step: "resolve_action" });
      }
    } else {
      const hasRole = actorHand.includes(claimedRole);
      if (hasRole) {
        stateCtx.deck = swapRoleInHand(stateCtx.privateMap, stateCtx.deck, actorUid, claimedRole);
        stateCtx.dirtyPrivateUids.add(actorUid);
        stateCtx.deckDirty = true;
        addLog(game, `❗ ${pName(game, senderUid)} menuduh ${pName(game, actorUid)} (${getRoleName(claimedRole)}) — SALAH! Kartu ditukar.`);
        enterChooseLoss(game, stateCtx, senderUid, `salah menuduh ${getRoleName(claimedRole)}`, {
          step: "post_action_challenge"
        });
      } else {
        if (costPaid > 0 && game.players[actorUid]) {
          const refund = takeFromBank(game, costPaid);
          game.players[actorUid].coins += refund;
        }
        addLog(game, `❗ ${pName(game, senderUid)} menuduh ${pName(game, actorUid)} (${getRoleName(claimedRole)}) — BENAR! Aksi batal.`);
        enterChooseLoss(game, stateCtx, actorUid, `gagal gertak ${getRoleName(claimedRole)}`, {
          step: "next_turn"
        });
      }
    }
    changed = true;
  }
  // ==================== COUNTER (BLOKIR) ====================
  else if (type === "pass" && game.phase === "block_window") {
    const eligible = getBlockResponders(game);
    if (!eligible.includes(senderUid)) return { changed: false };
    game.responses = game.responses || {};
    if (game.responses[senderUid] === "pass") return { changed: false };
    game.responses[senderUid] = "pass";
    changed = true;

    if (eligible.every((uid) => game.responses[uid] === "pass")) {
      resolvePendingAction(game, stateCtx);
    }
  } else if (type === "block" && game.phase === "block_window") {
    const eligible = getBlockResponders(game);
    const allowedRoles = getAllowedBlockRoles(game);
    const blockRole = payload.role;
    if (!eligible.includes(senderUid) || !allowedRoles.includes(blockRole)) return { changed: false };

    game.pending.block = { blockerUid: senderUid, role: blockRole };
    game.phase = "challenge_block_window";
    game.responses = {};
    game.deadlineAt = Date.now() + TIMERS.RESPONSE_MS;
    addLog(game, `🛡 ${pName(game, senderUid)} melakukan Counter dengan klaim ${getRoleName(blockRole)}.`);
    changed = true;
  }
  // ==================== TUDUH COUNTER ====================
  else if (type === "pass" && game.phase === "challenge_block_window") {
    const eligible = getBlockChallengeResponders(game);
    if (!eligible.includes(senderUid)) return { changed: false };
    game.responses = game.responses || {};
    if (game.responses[senderUid] === "pass") return { changed: false };
    game.responses[senderUid] = "pass";
    changed = true;

    if (eligible.every((uid) => game.responses[uid] === "pass")) {
      addLog(game, `Counter ${pName(game, game.pending.block.blockerUid)} berhasil. Aksi batal.`);
      advanceTurn(game, stateCtx.deck);
    }
  } else if (type === "challenge" && game.phase === "challenge_block_window") {
    const eligible = getBlockChallengeResponders(game);
    if (!eligible.includes(senderUid)) return { changed: false };
    const { blockerUid, role } = game.pending.block;
    const blockerHand = toArray(stateCtx.privateMap[blockerUid]?.hand);

    if (blockerHand.includes(role)) {
      stateCtx.deck = swapRoleInHand(stateCtx.privateMap, stateCtx.deck, blockerUid, role);
      stateCtx.dirtyPrivateUids.add(blockerUid);
      stateCtx.deckDirty = true;
      addLog(game, `❗ ${pName(game, senderUid)} menuduh Counter ${getRoleName(role)} — SALAH! Counter sah & kartu ditukar.`);
      enterChooseLoss(game, stateCtx, senderUid, `salah menuduh Counter ${getRoleName(role)}`, {
        step: "next_turn"
      });
    } else {
      addLog(game, `❗ ${pName(game, senderUid)} menuduh Counter ${getRoleName(role)} — BENAR! Counter gagal.`);
      enterChooseLoss(game, stateCtx, blockerUid, `gagal gertak Counter ${getRoleName(role)}`, {
        step: "resolve_action"
      });
    }
    changed = true;
  }
  // ==================== BUKA KARTU KALAH ====================
  else if (type === "lose_card" && game.phase === "choose_loss" && senderUid === game.loss?.targetUid) {
    const cardIndex = Number(payload.cardIndex);
    const hand = toArray(stateCtx.privateMap[senderUid]?.hand);
    if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= hand.length) return { changed: false };

    const { reason, afterLoss } = game.loss;
    revealCardFromHand(game, stateCtx.privateMap, senderUid, cardIndex, reason);
    stateCtx.dirtyPrivateUids.add(senderUid);
    if (!checkWinner(game)) {
      runAfterLoss(game, stateCtx, afterLoss);
    }
    changed = true;
  }
  // ==================== SHUFFLE KABINET / MENTERI ====================
  else if (type === "exchange_confirm" && game.phase === "exchange_choose" && senderUid === game.pending?.actorUid) {
    const pool = toArray(stateCtx.privateMap[senderUid]?.exchangePool);
    const keepCount = toArray(stateCtx.privateMap[senderUid]?.hand).length;
    const rawIndices = toArray(payload.indices).map(Number);
    const unique = [...new Set(rawIndices)].filter((n) => Number.isInteger(n) && n >= 0 && n < pool.length);
    if (unique.length !== keepCount) return { changed: false };

    const kept = [];
    const returned = [];
    pool.forEach((card, i) => {
      if (unique.includes(i)) kept.push(card);
      else returned.push(card);
    });

    stateCtx.privateMap[senderUid].hand = kept;
    stateCtx.privateMap[senderUid].exchangePool = null;
    stateCtx.deck = shuffleDeck(stateCtx.deck.concat(returned));
    stateCtx.dirtyPrivateUids.add(senderUid);
    stateCtx.deckDirty = true;

    addLog(game, `${pName(game, senderUid)} selesai menukar kartu dengan Deck.`);
    advanceTurn(game, stateCtx.deck);
    changed = true;
  }
  // ==================== KEPO (CEPU) ====================
  else if (type === "examine_show" && game.phase === "examine_target_choose" && senderUid === game.pending?.targetUid) {
    const hand = toArray(stateCtx.privateMap[senderUid]?.hand);
    const cardIndex = Number(payload.cardIndex);
    if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= hand.length) return { changed: false };

    const actorUid = game.pending.actorUid;
    stateCtx.privateMap[actorUid].examineCard = {
      targetUid: senderUid,
      role: hand[cardIndex],
      cardIndex
    };
    stateCtx.dirtyPrivateUids.add(actorUid);

    game.phase = "examine_decide";
    game.deadlineAt = Date.now() + TIMERS.CHOICE_MS;
    addLog(game, `${pName(game, actorUid)} sedang melihat 1 kartu ${pName(game, senderUid)}.`);
    changed = true;
  } else if (type === "examine_decide" && game.phase === "examine_decide" && senderUid === game.pending?.actorUid) {
    const info = stateCtx.privateMap[senderUid]?.examineCard;
    if (!info) return { changed: false };

    if (payload.decision === "swap") {
      const idx = Number.isInteger(info.cardIndex) ? info.cardIndex : 0;
      stateCtx.deck = swapCardAtIndex(stateCtx.privateMap, stateCtx.deck, info.targetUid, idx);
      stateCtx.dirtyPrivateUids.add(info.targetUid);
      stateCtx.deckDirty = true;
      addLog(game, `${pName(game, senderUid)} memaksa ${pName(game, info.targetUid)} mengganti kartunya.`);
    } else {
      addLog(game, `${pName(game, senderUid)} mengembalikan kartu ${pName(game, info.targetUid)}.`);
    }

    stateCtx.privateMap[senderUid].examineCard = null;
    stateCtx.dirtyPrivateUids.add(senderUid);
    advanceTurn(game, stateCtx.deck);
    changed = true;
  }

  syncDeckCount(game, stateCtx.deck);

  return {
    changed,
    game,
    deck: stateCtx.deck,
    privateMap: stateCtx.privateMap,
    dirtyPrivateUids: Array.from(stateCtx.dirtyPrivateUids),
    deckDirty: stateCtx.deckDirty
  };
}

export function handleTimeout(rawGame, rawDeck, rawPrivateMap) {
  if (!rawGame || !rawGame.deadlineAt || rawGame.phase === "game_over") return { changed: false };
  if (Date.now() < rawGame.deadlineAt) return { changed: false };

  if (rawGame.phase === "turn_start") {
    const uid = rawGame.turnUid;
    if ((rawGame.players[uid]?.coins || 0) >= 10) {
      const targets = getValidTargets(rawGame, uid);
      return processCommand(rawGame, rawDeck, rawPrivateMap, uid, "action", { action: "suap", targetUid: targets[0] });
    }
    return processCommand(rawGame, rawDeck, rawPrivateMap, uid, "action", { action: "pajak" });
  }

  // Auto-pass semua pemain yang belum merespons sekaligus (cepat di 10 pemain)
  if (
    rawGame.phase === "challenge_window" ||
    rawGame.phase === "block_window" ||
    rawGame.phase === "challenge_block_window"
  ) {
    const getEligible =
      rawGame.phase === "challenge_window"
        ? getChallengeResponders
        : rawGame.phase === "block_window"
        ? getBlockResponders
        : getBlockChallengeResponders;

    let curGame = rawGame;
    let curDeck = rawDeck;
    let curPriv = rawPrivateMap;
    let anyChanged = false;
    let dirtySet = new Set();
    let deckDirty = false;
    const missing = getEligible(curGame).filter((uid) => curGame.responses?.[uid] !== "pass");

    for (const uid of missing) {
      const res = processCommand(curGame, curDeck, curPriv, uid, "pass", {});
      if (res.changed) {
        anyChanged = true;
        curGame = res.game;
        curDeck = res.deck;
        curPriv = res.privateMap;
        res.dirtyPrivateUids.forEach((u) => dirtySet.add(u));
        deckDirty = deckDirty || res.deckDirty;
        if (curGame.phase !== rawGame.phase) break;
      }
    }
    return anyChanged
      ? { changed: true, game: curGame, deck: curDeck, privateMap: curPriv, dirtyPrivateUids: Array.from(dirtySet), deckDirty }
      : { changed: false };
  }

  if (rawGame.phase === "choose_loss") {
    return processCommand(rawGame, rawDeck, rawPrivateMap, rawGame.loss.targetUid, "lose_card", { cardIndex: 0 });
  }

  if (rawGame.phase === "antek_choose_self" || rawGame.phase === "antek_choose_other") {
    return processCommand(rawGame, rawDeck, rawPrivateMap, rawGame.pending.actorUid, "antek_pick", { cardIndex: 0 });
  }

  if (rawGame.phase === "exchange_choose") {
    const uid = rawGame.pending.actorUid;
    const keepCount = toArray(rawPrivateMap[uid]?.hand).length;
    const indices = Array.from({ length: keepCount }, (_, i) => i);
    return processCommand(rawGame, rawDeck, rawPrivateMap, uid, "exchange_confirm", { indices });
  }

  if (rawGame.phase === "examine_target_choose") {
    return processCommand(rawGame, rawDeck, rawPrivateMap, rawGame.pending.targetUid, "examine_show", { cardIndex: 0 });
  }

  if (rawGame.phase === "examine_decide") {
    return processCommand(rawGame, rawDeck, rawPrivateMap, rawGame.pending.actorUid, "examine_decide", { decision: "return" });
  }

  return { changed: false };
}
