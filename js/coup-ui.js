import {
  db,
  ref,
  get,
  set,
  push,
  remove,
  onValue,
  onChildAdded
} from "./firebase.js";
import {
  ROLE_INFO,
  ACTION_LABELS,
  COUP_ASSETS,
  getRoleName,
  getPartyInfo
} from "./coup-data.js";
import {
  createInitialGameState,
  processCommand,
  handleTimeout,
  getValidTargets,
  getAnyOtherTargets,
  getChallengeResponders,
  getBlockResponders,
  getBlockChallengeResponders,
  getAllowedBlockRoles,
  toArray
} from "./coup-engine.js";

// Simpan URL aset yang belum ada supaya tidak spam 404 tiap render
const missingAssets = new Set();

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function assetImg(src, alt, className = "") {
  if (!src || missingAssets.has(src)) return "";
  return `<img class="${className}" data-asset-src="${src}" src="${src}" alt="${escapeHtml(alt)}" decoding="async" />`;
}

function bindMissingAssetGuards(container) {
  container.querySelectorAll("img[data-asset-src]").forEach((img) => {
    img.addEventListener(
      "error",
      () => {
        missingAssets.add(img.dataset.assetSrc);
        img.remove();
      },
      { once: true }
    );
  });
}

function getInitials(name) {
  const parts = (name || "?").trim().split(/\s+/);
  return parts.length >= 2
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : (parts[0] || "?").slice(0, 2).toUpperCase();
}

function coinImg(sizeClass = "") {
  return `<span class="coin-icon-wrap ${sizeClass}">${assetImg(COUP_ASSETS.coin, "koin")}<span class="coin-fallback">●</span></span>`;
}

function formatFirebaseError(err) {
  const code = String(err?.code || err?.message || "");
  if (code.includes("PERMISSION_DENIED") || code.includes("permission-denied")) {
    return "Akses ditolak (PERMISSION_DENIED). Pastikan Security Rules terbaru (termasuk node gameSecrets & inbox sejajar dengan rooms) sudah di-Publish di Firebase Console.";
  }
  if (code.includes("offline") || code.includes("network")) {
    return "Koneksi terputus dari Firebase. Cek sinyal internet lalu coba lagi.";
  }
  return `Error Firebase: ${code || "tidak diketahui"}.`;
}

// ==================== HOW TO PLAY MODAL ====================
const HOWTO_TABS = [
  {
    id: "dasar",
    label: "Dasar",
    html: `
      <ul class="howto-list">
        <li><strong>Tujuan:</strong> Jadi pemain terakhir yang masih punya kartu tertutup.</li>
        <li><strong>Awal Main:</strong> Setiap pemain dapat <strong>2 kartu karakter tertutup</strong> dan <strong>2 koin</strong> dari Bank (total 50 koin).</li>
        <li><strong>Wajib Suap:</strong> Kalau koinmu <strong>10 atau lebih</strong> saat giliranmu, kamu wajib melakukan <strong>Suap</strong>.</li>
        <li><strong>Gertak &amp; Tuduh:</strong> Kamu boleh memakai aksi/counter karakter apa pun meski tidak punya kartunya. Lawan punya 15 detik untuk <strong>Tuduh</strong>.</li>
        <li><strong>Hasil Tuduhan:</strong> Jika tertuduh <em>tidak bisa</em> membuktikan → aksinya batal &amp; buka 1 kartu. Jika <em>bisa</em> membuktikan → penuduh buka 1 kartu, lalu tertuduh tukar kartu buktinya dengan kartu acak dari Deck.</li>
      </ul>
    `
  },
  {
    id: "karakter",
    label: "Karakter",
    html: `
      <div class="howto-roles">
        ${["admin", "agen", "mafia", "ambatukam", "limbat", "cepu"]
          .map((id) => {
            const r = ROLE_INFO[id];
            const note = id === "ambatukam" ? "Base" : id === "cepu" ? "DLC" : "Semua";
            return `
              <div class="howto-role-item">
                <span class="howto-role-dot" style="background:${r.color}; border-color:${r.accent};">${r.icon}</span>
                <div>
                  <strong>${r.name} <small>(${note})</small></strong>
                  <p>${r.shortAction} • Counter: ${r.blockText}</p>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `
  },
  {
    id: "aksi",
    label: "Aksi",
    html: `
      <ul class="howto-list">
        <li><strong>Pajak:</strong> +1 koin dari Bank. Tidak bisa di-counter.</li>
        <li><strong>Korupsi:</strong> +2 koin dari Bank. Bisa di-counter <em>Admin</em>.</li>
        <li><strong>Suap:</strong> Bayar 7 koin ke Bank → lawan buka 1 kartu.</li>
        <li><strong>Antek-Antek:</strong> Bayar 1 koin (ganti 1 kartumu) atau 2 koin (ganti 1 kartu lawan acak dari Deck). Yang memakai aksi memilih kartu mana yang diganti.</li>
        <li><strong>Suntikan Dana (Admin):</strong> +3 koin dari Bank.</li>
        <li><strong>Petrus (Agen):</strong> Bayar 3 koin → lawan buka 1 kartu. Bisa di-counter <em>Limbat</em>.</li>
        <li><strong>Pungli (Mafia):</strong> Curi maks 2 koin lawan. Bisa di-counter <em>Mafia / Ambatukam / Cepu</em>.</li>
        <li><strong>Shuffle Kabinet (Ambatukam):</strong> Ambil 2 kartu dari Deck, simpan sebanyak kartu hidupmu, kembalikan sisanya.</li>
      </ul>
    `
  },
  {
    id: "dlc",
    label: "Expansion",
    html: `
      <ul class="howto-list">
        <li><strong>2–10 Pemain:</strong> 3 kartu/karakter (2–6 pemain), 4 kartu (7–8 pemain), 5 kartu (9–10 pemain).</li>
        <li><strong>Cepu ganti Ambatukam:</strong> Bisa <em>Shuffle Menteri</em> (tarik 1 kartu), <em>Kepo</em> (lihat 1 kartu lawan &amp; boleh paksa tukar), dan counter <em>Pungli</em>.</li>
        <li><strong>Partai PDI &amp; GERINDA:</strong> Tidak boleh <em>Suap</em>, <em>Petrus</em>, <em>Pungli</em>, atau <em>Counter Korupsi</em> ke sesama partai (kecuali semua yang tersisa satu partai).</li>
        <li><strong>Jilat:</strong> Bayar 1 koin ke APBN (pindah partai sendiri) atau 2 koin ke APBN (pindahkan partai lawan).</li>
        <li><strong>Proyek:</strong> Klaim <em>tidak punya Admin</em> untuk mengambil semua koin di APBN.</li>
      </ul>
    `
  }
];

export function openHowToPlayModal() {
  let modal = document.getElementById("howto-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "howto-modal";
    modal.className = "modal-backdrop";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    document.body.appendChild(modal);
  }

  let activeTab = "dasar";

  function render() {
    const current = HOWTO_TABS.find((t) => t.id === activeTab) || HOWTO_TABS[0];
    modal.innerHTML = `
      <div class="wood-panel howto-card">
        <div class="section-head">
          <h2>Cara Bermain Coup</h2>
          <button id="btn-howto-close" class="btn btn-mini" type="button">Tutup</button>
        </div>
        <div class="howto-tabs">
          ${HOWTO_TABS.map(
            (t) =>
              `<button type="button" class="howto-tab ${t.id === activeTab ? "active" : ""}" data-tab="${t.id}">${t.label}</button>`
          ).join("")}
        </div>
        <div class="howto-body">${current.html}</div>
      </div>
    `;

    modal.querySelector("#btn-howto-close").addEventListener("click", () => modal.remove());
    modal.querySelectorAll(".howto-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.tab;
        render();
      });
    });
  }

  modal.onclick = (e) => {
    if (e.target === modal) modal.remove();
  };
  render();
}

// ==================== GAME RUNTIME ====================
let ctx = null;

export function unmountCoupGame() {
  if (!ctx) return;
  if (ctx.tickTimer) clearInterval(ctx.tickTimer);
  if (ctx.bootTimer) clearTimeout(ctx.bootTimer);
  ctx.unsubs.forEach((fn) => {
    try {
      fn();
    } catch {
      // Abaikan
    }
  });
  if (ctx.container) ctx.container.innerHTML = "";
  ctx = null;
}

export function mountCoupGame({
  container,
  roomCode,
  uid,
  initialHostId,
  playersEntries,
  hasExpansion,
  isMuted,
  onBackToLobby,
  onLeaveRoom
}) {
  unmountCoupGame();

  ctx = {
    container,
    roomCode,
    uid,
    hostId: initialHostId,
    isHost: initialHostId === uid,
    playersEntries,
    hasExpansion,
    isMuted,
    onBackToLobby,
    onLeaveRoom,

    game: null,
    myPrivate: { hand: [], exchangePool: null, examineCard: null },
    hostState: { game: null, deck: [], privateMap: {} },
    hostQueue: Promise.resolve(),
    processedMsgIds: new Set(),

    selectedTargetAction: null,
    exchangeSelected: [],
    showLog: false,
    showMenu: false,
    hostDisconnected: false,
    lastPhase: null,
    lastRenderKey: null,
    unsubs: [],
    tickTimer: null,
    bootTimer: null
  };

  renderSkeleton();
  showBootStatus(
    ctx.isHost
      ? "Mengocok deck dan membagikan kartu..."
      : "Menunggu Host menyiapkan meja..."
  );

  // Jaga-jaga kalau lebih dari 10 detik belum masuk ke meja
  ctx.bootTimer = setTimeout(() => {
    if (!ctx || ctx.game) return;
    showBootError(
      ctx.isHost
        ? "Terlalu lama terhubung ke Firebase. Cek koneksi internet atau pastikan Security Rules (gameSecrets & inbox) sudah di-Publish."
        : "Belum menerima data meja dari Host. Pastikan Security Rules Firebase sudah diperbarui dan Host masih aktif."
    );
  }, 10000);

  attachListeners();

  if (ctx.isHost) {
    bootstrapHostMatch(false);
  }
}

function renderSkeleton() {
  if (!ctx) return;
  ctx.container.innerHTML = `
    <div class="coup-shell">
      <div class="coup-bg-overlay" aria-hidden="true"></div>
      <div id="coup-content" class="coup-content"></div>
    </div>
  `;
}

function showBootStatus(message) {
  if (!ctx || ctx.game) return;
  const content = ctx.container.querySelector("#coup-content");
  if (!content) return;
  content.innerHTML = `
    <div class="wood-panel coup-loading">
      <strong style="display:block; margin-bottom:6px;">Menyiapkan meja permainan...</strong>
      <p class="hint-small">${escapeHtml(message)}</p>
      <div class="playing-actions" style="margin-top:14px;">
        ${ctx.isHost ? `<button id="btn-boot-lobby" class="btn btn-ghost" type="button">Kembali ke Lobi</button>` : ""}
        <button id="btn-boot-leave" class="btn btn-crimson-outline" type="button">Keluar Room</button>
      </div>
    </div>
  `;
  const btnLobby = content.querySelector("#btn-boot-lobby");
  if (btnLobby) btnLobby.addEventListener("click", () => ctx.onBackToLobby());
  const btnLeave = content.querySelector("#btn-boot-leave");
  if (btnLeave) btnLeave.addEventListener("click", () => ctx.onLeaveRoom());
}

function showBootError(message) {
  if (!ctx || ctx.game) return;
  const content = ctx.container.querySelector("#coup-content");
  if (!content) return;
  content.innerHTML = `
    <div class="wood-panel coup-loading">
      <strong style="display:block; margin-bottom:6px; color:#ff9b8e;">Gagal Menyiapkan Meja</strong>
      <p class="hint-small">${escapeHtml(message)}</p>
      <div class="playing-actions" style="margin-top:14px;">
        ${ctx.isHost ? `<button id="btn-boot-retry" class="btn btn-gold" type="button">Coba Lagi</button>` : ""}
        ${ctx.isHost ? `<button id="btn-boot-lobby" class="btn btn-ghost" type="button">Kembali ke Lobi</button>` : ""}
        <button id="btn-boot-leave" class="btn btn-crimson-outline" type="button">Keluar Room</button>
      </div>
    </div>
  `;
  const btnRetry = content.querySelector("#btn-boot-retry");
  if (btnRetry) btnRetry.addEventListener("click", () => bootstrapHostMatch(false));
  const btnLobby = content.querySelector("#btn-boot-lobby");
  if (btnLobby) btnLobby.addEventListener("click", () => ctx.onBackToLobby());
  const btnLeave = content.querySelector("#btn-boot-leave");
  if (btnLeave) btnLeave.addEventListener("click", () => ctx.onLeaveRoom());
}

function clearBootTimer() {
  if (ctx?.bootTimer) {
    clearTimeout(ctx.bootTimer);
    ctx.bootTimer = null;
  }
}

function attachListeners() {
  const gameRef = ref(db, `rooms/${ctx.roomCode}/game`);
  const privateRef = ref(db, `gameSecrets/${ctx.roomCode}/private/${ctx.uid}`);
  const hostIdRef = ref(db, `rooms/${ctx.roomCode}/hostId`);

  ctx.unsubs.push(
    onValue(hostIdRef, (snap) => {
      if (!ctx) return;
      const newHostId = snap.val();
      if (newHostId && newHostId !== ctx.hostId) {
        ctx.hostId = newHostId;
        ctx.hostDisconnected = true;
        renderGame();
      }
    })
  );

  ctx.unsubs.push(
    onValue(
      gameRef,
      (snap) => {
        if (!ctx || !snap.exists()) return;
        clearBootTimer();
        const nextGame = snap.val();
        const prevPhase = ctx.lastPhase;
        ctx.game = nextGame;
        ctx.lastPhase = nextGame.phase;

        if (prevPhase && prevPhase !== nextGame.phase) {
          ctx.selectedTargetAction = null;
          if (nextGame.phase === "exchange_choose") ctx.exchangeSelected = [];
        }
        renderGame();
      },
      (err) => {
        clearBootTimer();
        showBootError(formatFirebaseError(err));
      }
    )
  );

  ctx.unsubs.push(
    onValue(
      privateRef,
      (snap) => {
        if (!ctx) return;
        const data = snap.val() || {};
        ctx.myPrivate = {
          hand: toArray(data.hand),
          exchangePool: data.exchangePool ? toArray(data.exchangePool) : null,
          examineCard: data.examineCard || null
        };
        if (ctx.game) renderGame();
      },
      (err) => {
        if (!ctx || ctx.game) return;
        clearBootTimer();
        showBootError(formatFirebaseError(err));
      }
    )
  );

  if (ctx.isHost) {
    const inboxRef = ref(db, `rooms/${ctx.roomCode}/inbox`);
    ctx.unsubs.push(
      onChildAdded(inboxRef, (snap) => {
        if (!ctx || !ctx.isHost) return;
        const msgId = snap.key;
        if (ctx.processedMsgIds.has(msgId)) return;
        ctx.processedMsgIds.add(msgId);
        const val = snap.val();
        remove(snap.ref).catch(() => {});
        if (val && val.uid && val.type) {
          enqueueHostCommand(val.uid, val.type, val.payload || {});
        }
      })
    );
  }

  ctx.tickTimer = setInterval(() => {
    if (!ctx || !ctx.game) return;
    updateCountdownDOM();
    if (ctx.isHost && ctx.hostState.game && ctx.hostState.game.phase !== "game_over") {
      if (ctx.hostState.game.deadlineAt && Date.now() >= ctx.hostState.game.deadlineAt) {
        enqueueHostTimeout();
      }
    }
  }, 500);
}

async function bootstrapHostMatch(forceRematch) {
  const runCtx = ctx;
  if (!runCtx || !runCtx.isHost) return;

  if (!forceRematch && !runCtx.game) {
    showBootStatus("Menghubungkan ke database...");
  }

  try {
    if (!forceRematch) {
      const gameSnap = await get(ref(db, `rooms/${runCtx.roomCode}/game`));
      if (runCtx !== ctx) return;
      if (gameSnap.exists()) {
        const [deckSnap, privSnap] = await Promise.all([
          get(ref(db, `gameSecrets/${runCtx.roomCode}/deck`)),
          get(ref(db, `gameSecrets/${runCtx.roomCode}/private`))
        ]);
        if (runCtx !== ctx) return;
        runCtx.hostState = {
          game: gameSnap.val(),
          deck: toArray(deckSnap.val()),
          privateMap: privSnap.val() || {}
        };
        runCtx.game = runCtx.hostState.game;
        clearBootTimer();
        renderGame(true);
        return;
      }
    }

    let entries = runCtx.playersEntries;
    if (forceRematch) {
      const pSnap = await get(ref(db, `rooms/${runCtx.roomCode}/players`));
      if (runCtx !== ctx) return;
      if (pSnap.exists()) {
        entries = Object.entries(pSnap.val()).sort(
          (a, b) => (Number(a[1]?.joinedAt) || 0) - (Number(b[1]?.joinedAt) || 0)
        );
      }
    }

    if (!runCtx.game) showBootStatus("Menyimpan deck & kartu pemain...");

    const { game, deck, privateMap } = createInitialGameState({
      matchId: `${Date.now()}`,
      playersEntries: entries,
      hasExpansion: runCtx.hasExpansion
    });

    runCtx.hostState = { game, deck, privateMap };
    runCtx.processedMsgIds.clear();
    runCtx.lastRenderKey = null;

    await Promise.all([
      set(ref(db, `gameSecrets/${runCtx.roomCode}`), { deck, private: privateMap }),
      forceRematch ? remove(ref(db, `rooms/${runCtx.roomCode}/inbox`)).catch(() => {}) : Promise.resolve()
    ]);
    if (runCtx !== ctx) return;

    await set(ref(db, `rooms/${runCtx.roomCode}/game`), game);
  } catch (err) {
    if (runCtx !== ctx) return;
    clearBootTimer();
    console.error("Gagal memulai Coup:", err);
    showBootError(formatFirebaseError(err));
  }
}

async function persistHostState(dirtyPrivateUids, deckDirty) {
  if (!ctx) return;
  const writes = [];

  if (deckDirty) {
    writes.push(set(ref(db, `gameSecrets/${ctx.roomCode}/deck`), ctx.hostState.deck));
  }

  dirtyPrivateUids.forEach((pUid) => {
    const pData = ctx.hostState.privateMap[pUid] || { hand: [] };
    writes.push(
      set(ref(db, `gameSecrets/${ctx.roomCode}/private/${pUid}`), {
        hand: toArray(pData.hand),
        exchangePool: pData.exchangePool ? toArray(pData.exchangePool) : null,
        examineCard: pData.examineCard || null
      })
    );
  });

  if (writes.length > 0) await Promise.all(writes);
  await set(ref(db, `rooms/${ctx.roomCode}/game`), ctx.hostState.game);
}

function enqueueHostCommand(senderUid, type, payload) {
  if (!ctx) return;
  ctx.hostQueue = ctx.hostQueue
    .then(async () => {
      if (!ctx || !ctx.isHost || !ctx.hostState.game) return;
      const res = processCommand(
        ctx.hostState.game,
        ctx.hostState.deck,
        ctx.hostState.privateMap,
        senderUid,
        type,
        payload
      );
      if (!res.changed) return;
      ctx.hostState.game = res.game;
      ctx.hostState.deck = res.deck;
      ctx.hostState.privateMap = res.privateMap;
      await persistHostState(res.dirtyPrivateUids, res.deckDirty);
    })
    .catch((err) => console.error("Host command error:", err));
}

function enqueueHostTimeout() {
  if (!ctx) return;
  ctx.hostQueue = ctx.hostQueue
    .then(async () => {
      if (!ctx || !ctx.isHost || !ctx.hostState.game) return;
      const res = handleTimeout(ctx.hostState.game, ctx.hostState.deck, ctx.hostState.privateMap);
      if (!res.changed) return;
      ctx.hostState.game = res.game;
      ctx.hostState.deck = res.deck;
      ctx.hostState.privateMap = res.privateMap;
      await persistHostState(res.dirtyPrivateUids, res.deckDirty);
    })
    .catch((err) => console.error("Timeout error:", err));
}

function sendMove(type, payload = {}) {
  if (!ctx || !ctx.game) return;
  if (ctx.isHost) {
    enqueueHostCommand(ctx.uid, type, payload);
  } else {
    push(ref(db, `rooms/${ctx.roomCode}/inbox`), {
      uid: ctx.uid,
      type,
      payload,
      ts: Date.now()
    }).catch((err) => console.error("Gagal kirim aksi:", err));
  }
}

function updateCountdownDOM() {
  if (!ctx || !ctx.game) return;
  const el = ctx.container.querySelector("#coup-timer");
  if (!el) return;
  if (!ctx.game.deadlineAt) {
    el.textContent = "—";
    return;
  }
  const sec = Math.max(0, Math.ceil((ctx.game.deadlineAt - Date.now()) / 1000));
  el.textContent = `${sec}d`;
  el.classList.toggle("urgent", sec <= 5);
}

function buildRoleCardHTML(roleId, { selectable = false, selected = false, dead = false, badge = "" } = {}) {
  const info = ROLE_INFO[roleId] || { name: roleId, shortAction: "", blockText: "", color: "#3b2316", accent: "#e7bc67", icon: "?", image: "" };
  const classes = ["coup-card"];
  if (selectable) classes.push("selectable");
  if (selected) classes.push("selected");
  if (dead) classes.push("dead");

  return `
    <div class="${classes.join(" ")}" style="--card-bg:${info.color}; --card-accent:${info.accent};">
      ${assetImg(info.image, info.name, "coup-card-img")}
      <div class="coup-card-art">
        <span class="coup-card-icon">${info.icon}</span>
      </div>
      <div class="coup-card-body">
        <strong class="coup-card-name">${escapeHtml(info.name)}</strong>
        <span class="coup-card-desc">${escapeHtml(info.shortAction)}</span>
        ${info.blockText && info.blockText !== "—" ? `<span class="coup-card-block">${escapeHtml(info.blockText)}</span>` : ""}
      </div>
      ${badge ? `<span class="coup-card-badge">${escapeHtml(badge)}</span>` : ""}
      ${dead ? `<span class="coup-dead-stamp">TERBUKA</span>` : ""}
    </div>
  `;
}

function buildBackCardHTML(label = "", selectable = false) {
  return `
    <div class="coup-card card-back-face ${selectable ? "selectable" : ""}">
      ${assetImg(COUP_ASSETS.cardBack, "Kartu tertutup", "coup-card-img")}
      <div class="coup-card-art"><span class="coup-card-icon">?</span></div>
      ${label ? `<div class="coup-card-body"><strong class="coup-card-name">${escapeHtml(label)}</strong></div>` : ""}
    </div>
  `;
}

function buildPartyBadgeHTML(partyId, compact = false) {
  if (!partyId) return "";
  const p = getPartyInfo(partyId);
  return `
    <span class="party-chip ${compact ? "compact" : ""}" style="--party-bg:${p.color}; --party-accent:${p.accent};" title="${escapeHtml(p.name)}">
      <span class="party-thumb">
        ${assetImg(p.image, p.name)}
        <span class="party-thumb-fb">${escapeHtml(p.shortName.slice(0, 2))}</span>
      </span>
      <span class="party-text">${escapeHtml(compact ? p.shortName : p.name)}</span>
    </span>
  `;
}

function getResponseProgressText(game) {
  let eligible = [];
  if (game.phase === "challenge_window") eligible = getChallengeResponders(game);
  else if (game.phase === "block_window") eligible = getBlockResponders(game);
  else if (game.phase === "challenge_block_window") eligible = getBlockChallengeResponders(game);
  else return "";
  const passed = eligible.filter((u) => game.responses?.[u] === "pass").length;
  return `(${passed}/${eligible.length} lewat)`;
}

function getBannerText(game) {
  const p = (id) => escapeHtml(game.players[id]?.name || "Pemain");
  if (game.phase === "turn_start") {
    const coins = game.players[game.turnUid]?.coins || 0;
    if (game.turnUid === ctx.uid) {
      return coins >= 10 ? "Koinmu ≥ 10! Kamu wajib melakukan Suap." : "Giliranmu! Pilih satu aksi di bawah.";
    }
    return `Giliran ${p(game.turnUid)}...`;
  }
  if (game.phase === "challenge_window") {
    const act = game.pending;
    const prog = getResponseProgressText(game);
    if (act.isReverseClaim) {
      return `${p(act.actorUid)} klaim TIDAK punya Admin (Proyek ${game.apbn} koin). ${prog}`;
    }
    const tgt = act.targetUid ? ` ke ${p(act.targetUid)}` : "";
    return `${p(act.actorUid)} klaim ${escapeHtml(getRoleName(act.claimedRole))} (${escapeHtml(ACTION_LABELS[act.action] || act.action)}${tgt}). ${prog}`;
  }
  if (game.phase === "block_window") {
    const act = game.pending;
    const prog = getResponseProgressText(game);
    if (act.action === "korupsi") {
      return `${p(act.actorUid)} ingin Korupsi (+2 koin). Ada yang Counter (Admin)? ${prog}`;
    }
    return `${p(act.actorUid)} melakukan ${escapeHtml(ACTION_LABELS[act.action])} ke ${p(act.targetUid)}. ${prog}`;
  }
  if (game.phase === "challenge_block_window") {
    const blk = game.pending.block;
    return `${p(blk.blockerUid)} Counter dengan ${escapeHtml(getRoleName(blk.role))}. Tuduh? ${getResponseProgressText(game)}`;
  }
  if (game.phase === "choose_loss") {
    return `${p(game.loss.targetUid)} harus membuka 1 kartu (${escapeHtml(game.loss.reason)}).`;
  }
  if (game.phase === "antek_choose_self") {
    return `${p(game.pending.actorUid)} memilih kartunya yang diganti (Antek-Antek)...`;
  }
  if (game.phase === "antek_choose_other") {
    return `${p(game.pending.actorUid)} memilih kartu ${p(game.pending.targetUid)} untuk diganti...`;
  }
  if (game.phase === "exchange_choose") {
    return `${p(game.pending.actorUid)} sedang menukar kartu dari Deck...`;
  }
  if (game.phase === "examine_target_choose") {
    return `${p(game.pending.targetUid)} memilih 1 kartu untuk diperlihatkan (Kepo)...`;
  }
  if (game.phase === "examine_decide") {
    return `${p(game.pending.actorUid)} sedang melihat kartu ${p(game.pending.targetUid)}...`;
  }
  if (game.phase === "game_over") {
    return game.winnerUid ? `🏆 ${p(game.winnerUid)} menang!` : "Permainan berakhir.";
  }
  return "";
}

function renderGame(force = false) {
  if (!ctx || !ctx.game) return;
  const root = ctx.container.querySelector("#coup-content");
  if (!root) return;

  const game = ctx.game;
  const renderKey = JSON.stringify({
    game,
    priv: ctx.myPrivate,
    sel: ctx.selectedTargetAction,
    ex: ctx.exchangeSelected,
    log: ctx.showLog,
    menu: ctx.showMenu,
    hd: ctx.hostDisconnected
  });
  if (!force && renderKey === ctx.lastRenderKey) return;
  ctx.lastRenderKey = renderKey;

  const order = toArray(game.order);
  const me = game.players[ctx.uid];
  const opponents = order.filter((id) => id !== ctx.uid);
  const logs = toArray(game.logs).slice().reverse();

  const topbarHTML = `
    <div class="wood-panel coup-topbar">
      <div class="coup-top-left">
        <span class="coup-room-tag">COUP${game.expansion ? " DLC" : ""} • ${escapeHtml(ctx.roomCode)}</span>
        <span class="meta-cap-pill">${order.length}P</span>
      </div>
      <div class="coup-top-right">
        <span id="coup-timer" class="timer-pill">—</span>
        <button id="btn-coup-howto" class="coup-chip-btn" type="button">?</button>
        <button id="btn-coup-log" class="coup-chip-btn" type="button">Log</button>
        <button id="btn-coup-menu" class="coup-chip-btn" type="button">Menu</button>
      </div>
    </div>
  `;

  const hostWarnHTML = ctx.hostDisconnected && !ctx.isHost
    ? `<div class="alert-banner">Host awal terputus dari pertandingan. Kembali ke lobi untuk mulai ulang.</div>`
    : "";

  const centerTableHTML = `
    <div class="wood-panel table-center ${game.expansion ? "has-apbn" : ""}">
      <div class="table-slot">
        <div class="table-coin-visual">
          ${assetImg(COUP_ASSETS.coin, "Bank Koin")}
          <span class="table-coin-fb">Rp</span>
        </div>
        <div class="table-slot-text">
          <span class="table-slot-label">Bank Koin</span>
          <strong class="table-slot-val">${Number(game.bank) || 0}</strong>
        </div>
      </div>

      <div class="table-slot">
        <div class="table-card-thumb">
          ${assetImg(COUP_ASSETS.cardBack, "Deck Kartu")}
          <span>${Number(game.deckCount) || 0}</span>
        </div>
        <div class="table-slot-text">
          <span class="table-slot-label">Deck</span>
          <strong class="table-slot-val">${Number(game.deckCount) || 0} kartu</strong>
        </div>
      </div>

      ${
        game.expansion
          ? `
        <div class="table-slot apbn-slot">
          <div class="table-card-thumb apbn">
            ${assetImg(COUP_ASSETS.apbn, "Kartu APBN")}
            <span>APBN</span>
          </div>
          <div class="table-slot-text">
            <span class="table-slot-label">APBN</span>
            <strong class="table-slot-val">${coinImg("tiny")} ${Number(game.apbn) || 0}</strong>
          </div>
        </div>
      `
          : ""
      }
    </div>
  `;

  const oppHTML = opponents
    .map((id) => {
      const p = game.players[id];
      if (!p) return "";
      const isTurn = game.turnUid === id && game.phase !== "game_over";
      const isTarget = game.pending?.targetUid === id;
      const revealed = toArray(p.revealed);
      const backsCount = Math.max(0, Number(p.liveCount) || 0);

      const backs = Array.from({ length: backsCount })
        .map(
          () => `
          <span class="mini-card back" title="Kartu tertutup">
            ${assetImg(COUP_ASSETS.cardBack, "?")}
            <span>?</span>
          </span>`
        )
        .join("");

      const opens = revealed
        .map((r) => {
          const info = ROLE_INFO[r];
          return `
            <span class="mini-card open" title="${escapeHtml(getRoleName(r))}">
              ${assetImg(info?.image, getRoleName(r))}
              <span>${escapeHtml(getRoleName(r).slice(0, 4))}</span>
            </span>`;
        })
        .join("");

      return `
        <div class="opp-card ${isTurn ? "is-turn" : ""} ${isTarget ? "is-target" : ""} ${!p.alive ? "is-dead" : ""}">
          <div class="opp-head">
            <span class="opp-avatar" style="background:${p.color}">${escapeHtml(getInitials(p.name))}</span>
            <div class="opp-meta">
              <strong class="opp-name">${escapeHtml(p.name)}</strong>
              <span class="coin-tag">${coinImg("tiny")} ${p.coins}</span>
            </div>
          </div>
          ${game.expansion && p.party ? `<div class="opp-party-row">${buildPartyBadgeHTML(p.party, true)}</div>` : ""}
          <div class="opp-cards">${backs}${opens}</div>
        </div>
      `;
    })
    .join("");

  const bannerHTML = `
    <div class="coup-banner ${
      game.phase === "challenge_window" || game.phase === "block_window" || game.phase === "challenge_block_window"
        ? "highlight"
        : ""
    }">
      ${getBannerText(game)}
    </div>
  `;

  const myHand = toArray(ctx.myPrivate.hand);
  const myRevealed = toArray(me?.revealed);
  const isChoosingLoss = game.phase === "choose_loss" && game.loss?.targetUid === ctx.uid;
  const isChoosingShow = game.phase === "examine_target_choose" && game.pending?.targetUid === ctx.uid;
  const isAntekSelf = game.phase === "antek_choose_self" && game.pending?.actorUid === ctx.uid;

  let myCardsHTML = "";
  myHand.forEach((role, idx) => {
    const selectable = isChoosingLoss || isChoosingShow || isAntekSelf;
    const badge = isChoosingLoss
      ? "Buka"
      : isChoosingShow
      ? "Perlihatkan"
      : isAntekSelf
      ? "Tukar"
      : "";
    myCardsHTML += `<button class="card-btn-wrap" data-card-idx="${idx}" ${selectable ? "" : "disabled"} type="button">${buildRoleCardHTML(role, { selectable, badge })}</button>`;
  });
  myRevealed.forEach((role) => {
    myCardsHTML += `<div class="card-btn-wrap">${buildRoleCardHTML(role, { dead: true })}</div>`;
  });

  const meHeaderHTML = me
    ? `
      <div class="me-head">
        <div class="me-identity">
          <strong>${escapeHtml(me.name)}</strong>
          ${
            !me.alive
              ? `<span class="tag tag-crimson">Kalah</span>`
              : game.turnUid === ctx.uid && game.phase === "turn_start"
              ? `<span class="tag tag-host">Giliranmu</span>`
              : ""
          }
        </div>
        <div class="me-stats">
          <span class="coin-tag big">${coinImg()} ${me.coins}</span>
          ${game.expansion && me.party ? buildPartyBadgeHTML(me.party, false) : ""}
        </div>
      </div>
    `
    : "";

  const controlsHTML = buildControlsHTML(game, me);

  const logHTML = ctx.showLog
    ? `
      <div class="wood-panel coup-log-panel">
        <div class="section-head">
          <h2>Riwayat Aksi</h2>
          <button id="btn-close-log" class="btn btn-mini" type="button">Tutup</button>
        </div>
        <ul class="coup-log-list">
          ${logs.map((l) => `<li>${escapeHtml(l.text)}</li>`).join("") || "<li>Belum ada aksi.</li>"}
        </ul>
      </div>
    `
    : "";

  const menuHTML = ctx.showMenu
    ? `
      <div class="modal-backdrop" id="coup-menu-backdrop">
        <div class="wood-panel modal-card">
          <h3>Menu Permainan</h3>
          <p>Kode Room: <strong>${escapeHtml(ctx.roomCode)}</strong></p>
          <div class="playing-actions">
            <button id="btn-menu-howto" class="btn btn-ghost" type="button">? Cara Bermain</button>
            ${ctx.isHost ? `<button id="btn-menu-lobby" class="btn btn-gold" type="button">Kembali ke Lobi</button>` : ""}
            <button id="btn-menu-leave" class="btn btn-crimson-outline" type="button">Keluar Room</button>
            <button id="btn-menu-close" class="btn btn-ghost" type="button">Lanjut Main</button>
          </div>
        </div>
      </div>
    `
    : "";

  root.innerHTML = `
    ${topbarHTML}
    ${hostWarnHTML}
    ${centerTableHTML}
    <div class="opp-grid">${oppHTML}</div>
    ${bannerHTML}
    <div class="wood-panel me-panel">
      ${meHeaderHTML}
      <div class="my-hand-row">${myCardsHTML}</div>
      <div class="controls-area">${controlsHTML}</div>
    </div>
    ${logHTML}
    ${menuHTML}
  `;

  bindMissingAssetGuards(root);
  updateCountdownDOM();
  bindDynamicEvents(game);
}

function buildControlsHTML(game, me) {
  if (game.phase === "game_over") {
    const winName = escapeHtml(game.winnerUid ? game.players[game.winnerUid]?.name : "—");
    return `
      <div class="gameover-box">
        <h3>🏆 Pemenang: ${winName}</h3>
        <div class="playing-actions">
          ${ctx.isHost ? `<button id="btn-rematch" class="btn btn-gold" type="button">Main Lagi</button>` : `<p class="hint-small">Menunggu Host memulai ulang...</p>`}
          ${ctx.isHost ? `<button id="btn-end-lobby" class="btn btn-ghost" type="button">Kembali ke Lobi</button>` : ""}
        </div>
      </div>
    `;
  }

  if (!me || !me.alive) {
    return `<p class="hint-small">Kamu sudah kalah — menonton sisa permainan.</p>`;
  }

  if (game.phase === "turn_start" && game.turnUid === ctx.uid) {
    if (ctx.selectedTargetAction) {
      const act = ctx.selectedTargetAction;
      const freeTarget = act === "antek_other" || act === "kepo" || act === "jilat_other";
      const validTargets = freeTarget
        ? getAnyOtherTargets(game, ctx.uid)
        : getValidTargets(game, ctx.uid, { requireCoins: act === "pungli" });

      return `
        <div class="subpanel">
          <div class="subpanel-head">
            <span>Target untuk <strong>${escapeHtml(ACTION_LABELS[act])}</strong></span>
            <button id="btn-cancel-target" class="btn btn-mini" type="button">Batal</button>
          </div>
          <div class="target-grid">
            ${validTargets
              .map((tid) => {
                const tp = game.players[tid];
                const partyTxt = game.expansion && tp.party ? ` • ${getPartyInfo(tp.party).shortName}` : "";
                return `<button class="btn btn-felt target-btn" data-target="${tid}" type="button">
                  ${escapeHtml(tp.name)} (${tp.coins} koin${escapeHtml(partyTxt)})
                </button>`;
              })
              .join("")}
          </div>
        </div>
      `;
    }

    const mustSuap = me.coins >= 10;
    const bankHasCoin = (Number(game.bank) || 0) > 0;
    const canSuap = me.coins >= 7 && getValidTargets(game, ctx.uid).length > 0;
    const canAntekSelf = !mustSuap && me.coins >= 1;
    const canAntekOther = !mustSuap && me.coins >= 2 && getAnyOtherTargets(game, ctx.uid).length > 0;
    const canPetrus = !mustSuap && me.coins >= 3 && getValidTargets(game, ctx.uid).length > 0;
    const canPungli = !mustSuap && getValidTargets(game, ctx.uid, { requireCoins: true }).length > 0;
    const canKepo = !mustSuap && game.expansion && getAnyOtherTargets(game, ctx.uid).length > 0;
    const canJilatSelf = !mustSuap && game.expansion && me.coins >= 1;
    const canJilatOther = !mustSuap && game.expansion && me.coins >= 2 && getAnyOtherTargets(game, ctx.uid).length > 0;
    const canProyek = !mustSuap && game.expansion && (Number(game.apbn) || 0) > 0;

    return `
      <div class="actions-grid">
        <button class="act-btn" data-action="pajak" ${mustSuap ? "disabled" : ""} type="button">
          <strong>Pajak</strong><span>+1 koin</span>
        </button>
        <button class="act-btn" data-action="korupsi" ${mustSuap || !bankHasCoin ? "disabled" : ""} type="button">
          <strong>Korupsi</strong><span>+2 koin</span>
        </button>
        <button class="act-btn gold-edge" data-action="suap" ${canSuap ? "" : "disabled"} type="button">
          <strong>Suap</strong><span>7 koin</span>
        </button>
        <button class="act-btn" data-action="antek_self" ${canAntekSelf ? "" : "disabled"} type="button">
          <strong>Antek (Diri)</strong><span>1 koin • tukar 1</span>
        </button>
        <button class="act-btn" data-action="antek_other" ${canAntekOther ? "" : "disabled"} type="button">
          <strong>Antek (Lawan)</strong><span>2 koin • tukar 1</span>
        </button>
        <button class="act-btn role-edge" data-action="suntikan_dana" ${mustSuap || !bankHasCoin ? "disabled" : ""} type="button">
          <strong>Suntikan Dana</strong><span>Admin • +3</span>
        </button>
        <button class="act-btn role-edge" data-action="petrus" ${canPetrus ? "" : "disabled"} type="button">
          <strong>Petrus</strong><span>Agen • 3 koin</span>
        </button>
        <button class="act-btn role-edge" data-action="pungli" ${canPungli ? "" : "disabled"} type="button">
          <strong>Pungli</strong><span>Mafia • curi 2</span>
        </button>
        ${
          !game.expansion
            ? `
          <button class="act-btn role-edge" data-action="shuffle_kabinet" ${mustSuap ? "disabled" : ""} type="button">
            <strong>Shuffle Kabinet</strong><span>Ambatukam</span>
          </button>
        `
            : `
          <button class="act-btn role-edge" data-action="shuffle_menteri" ${mustSuap ? "disabled" : ""} type="button">
            <strong>Shuffle Menteri</strong><span>Cepu • 1 kartu</span>
          </button>
          <button class="act-btn role-edge" data-action="kepo" ${canKepo ? "" : "disabled"} type="button">
            <strong>Kepo</strong><span>Cepu • lihat</span>
          </button>
          <button class="act-btn exp-edge" data-action="jilat_self" ${canJilatSelf ? "" : "disabled"} type="button">
            <strong>Jilat (Diri)</strong><span>1 koin → APBN</span>
          </button>
          <button class="act-btn exp-edge" data-action="jilat_other" ${canJilatOther ? "" : "disabled"} type="button">
            <strong>Jilat (Lawan)</strong><span>2 koin → APBN</span>
          </button>
          <button class="act-btn exp-edge" data-action="proyek" ${canProyek ? "" : "disabled"} type="button">
            <strong>Proyek</strong><span>Ambil APBN (${game.apbn || 0})</span>
          </button>
        `
        }
      </div>
    `;
  }

  if (game.phase === "antek_choose_other" && game.pending?.actorUid === ctx.uid) {
    const target = game.players[game.pending.targetUid];
    const count = Math.max(1, Number(target?.liveCount) || 2);
    return `
      <div class="subpanel">
        <div class="subpanel-head">
          <span>Pilih kartu tertutup milik <strong>${escapeHtml(target?.name || "Lawan")}</strong> untuk diganti:</span>
        </div>
        <div class="my-hand-row">
          ${Array.from({ length: count })
            .map(
              (_, i) =>
                `<button class="card-btn-wrap" data-antek-idx="${i}" type="button">${buildBackCardHTML(`Kartu #${i + 1}`, true)}</button>`
            )
            .join("")}
        </div>
      </div>
    `;
  }

  if (game.phase === "antek_choose_self" && game.pending?.actorUid === ctx.uid) {
    return `<p class="hint-small alert-text">Ketuk 1 kartumu di atas untuk diganti acak dari Deck.</p>`;
  }

  if (game.phase === "challenge_window") {
    const eligible = getChallengeResponders(game);
    if (eligible.includes(ctx.uid)) {
      if (game.responses?.[ctx.uid] === "pass") {
        return `<p class="hint-small">Kamu memilih Lewati. Menunggu pemain lain... ${getResponseProgressText(game)}</p>`;
      }
      const label = game.pending.isReverseClaim
        ? "Tuduh (Punya Admin!)"
        : `Tuduh ${getRoleName(game.pending.claimedRole)}!`;
      return `
        <div class="response-row">
          <button id="btn-challenge" class="btn btn-crimson" type="button">${escapeHtml(label)}</button>
          <button id="btn-pass" class="btn btn-ghost" type="button">Lewati</button>
        </div>
      `;
    }
    return `<p class="hint-small">Menunggu tuduhan pemain lain... ${getResponseProgressText(game)}</p>`;
  }

  if (game.phase === "block_window") {
    const eligible = getBlockResponders(game);
    if (eligible.includes(ctx.uid)) {
      if (game.responses?.[ctx.uid] === "pass") {
        return `<p class="hint-small">Kamu memilih Biarkan. Menunggu pemain lain... ${getResponseProgressText(game)}</p>`;
      }
      const blockRoles = getAllowedBlockRoles(game);
      return `
        <div class="response-row">
          ${blockRoles
            .map(
              (r) =>
                `<button class="btn btn-gold btn-block-role" data-role="${r}" type="button">Counter (${escapeHtml(getRoleName(r))})</button>`
            )
            .join("")}
          <button id="btn-pass" class="btn btn-ghost" type="button">Biarkan</button>
        </div>
      `;
    }
    return `<p class="hint-small">Menunggu pemain memutuskan Counter... ${getResponseProgressText(game)}</p>`;
  }

  if (game.phase === "challenge_block_window") {
    const eligible = getBlockChallengeResponders(game);
    if (eligible.includes(ctx.uid)) {
      if (game.responses?.[ctx.uid] === "pass") {
        return `<p class="hint-small">Kamu percaya Counter tersebut. Menunggu pemain lain... ${getResponseProgressText(game)}</p>`;
      }
      return `
        <div class="response-row">
          <button id="btn-challenge" class="btn btn-crimson" type="button">Tuduh Counter (${escapeHtml(getRoleName(game.pending.block.role))})!</button>
          <button id="btn-pass" class="btn btn-ghost" type="button">Percaya</button>
        </div>
      `;
    }
    return `<p class="hint-small">Menunggu apakah Counter-mu dituduh... ${getResponseProgressText(game)}</p>`;
  }

  if (game.phase === "choose_loss" && game.loss?.targetUid === ctx.uid) {
    return `<p class="hint-small alert-text">Ketuk salah satu kartu tertutupmu di atas untuk dibuka.</p>`;
  }

  if (game.phase === "exchange_choose" && game.pending?.actorUid === ctx.uid) {
    const pool = toArray(ctx.myPrivate.exchangePool);
    const keepCount = toArray(ctx.myPrivate.hand).length;
    return `
      <div class="subpanel">
        <div class="subpanel-head">
          <span>Simpan <strong>${keepCount} kartu</strong> (${ctx.exchangeSelected.length}/${keepCount})</span>
        </div>
        <div class="my-hand-row">
          ${pool
            .map((role, idx) => {
              const sel = ctx.exchangeSelected.includes(idx);
              return `<button class="card-btn-wrap" data-ex-idx="${idx}" type="button">${buildRoleCardHTML(role, {
                selectable: true,
                selected: sel,
                badge: sel ? "Simpan" : ""
              })}</button>`;
            })
            .join("")}
        </div>
        <button id="btn-confirm-exchange" class="btn btn-gold btn-block" ${
          ctx.exchangeSelected.length === keepCount ? "" : "disabled"
        } type="button">Konfirmasi Pilihan</button>
      </div>
    `;
  }

  if (game.phase === "examine_target_choose" && game.pending?.targetUid === ctx.uid) {
    return `<p class="hint-small alert-text">Ketuk 1 kartumu di atas untuk diperlihatkan ke Cepu.</p>`;
  }

  if (game.phase === "examine_decide" && game.pending?.actorUid === ctx.uid && ctx.myPrivate.examineCard) {
    const targetName = escapeHtml(game.players[ctx.myPrivate.examineCard.targetUid]?.name || "Lawan");
    return `
      <div class="subpanel">
        <div class="subpanel-head">
          <span>Kartu rahasia <strong>${targetName}</strong>:</span>
        </div>
        <div class="my-hand-row">
          <div class="card-btn-wrap">${buildRoleCardHTML(ctx.myPrivate.examineCard.role)}</div>
        </div>
        <div class="response-row">
          <button id="btn-ex-return" class="btn btn-felt" type="button">Kembalikan</button>
          <button id="btn-ex-swap" class="btn btn-crimson" type="button">Paksa Tukar</button>
        </div>
      </div>
    `;
  }

  return `<p class="hint-small">Menunggu ${escapeHtml(game.players[game.turnUid]?.name || "pemain lain")}...</p>`;
}

function bindDynamicEvents(game) {
  const root = ctx.container;

  const btnHowto = root.querySelector("#btn-coup-howto");
  if (btnHowto) btnHowto.addEventListener("click", () => openHowToPlayModal());
  const btnMenuHowto = root.querySelector("#btn-menu-howto");
  if (btnMenuHowto) btnMenuHowto.addEventListener("click", () => { ctx.showMenu = false; renderGame(); openHowToPlayModal(); });

  const btnLog = root.querySelector("#btn-coup-log");
  if (btnLog) btnLog.addEventListener("click", () => { ctx.showLog = !ctx.showLog; renderGame(); });
  const btnCloseLog = root.querySelector("#btn-close-log");
  if (btnCloseLog) btnCloseLog.addEventListener("click", () => { ctx.showLog = false; renderGame(); });

  const btnMenu = root.querySelector("#btn-coup-menu");
  if (btnMenu) btnMenu.addEventListener("click", () => { ctx.showMenu = true; renderGame(); });
  const btnMenuClose = root.querySelector("#btn-menu-close");
  if (btnMenuClose) btnMenuClose.addEventListener("click", () => { ctx.showMenu = false; renderGame(); });
  const menuBackdrop = root.querySelector("#coup-menu-backdrop");
  if (menuBackdrop) menuBackdrop.addEventListener("click", (e) => {
    if (e.target === menuBackdrop) { ctx.showMenu = false; renderGame(); }
  });
  const btnMenuLobby = root.querySelector("#btn-menu-lobby");
  if (btnMenuLobby) btnMenuLobby.addEventListener("click", () => { ctx.showMenu = false; ctx.onBackToLobby(); });
  const btnMenuLeave = root.querySelector("#btn-menu-leave");
  if (btnMenuLeave) btnMenuLeave.addEventListener("click", () => { ctx.showMenu = false; ctx.onLeaveRoom(); });

  const btnEndLobby = root.querySelector("#btn-end-lobby");
  if (btnEndLobby) btnEndLobby.addEventListener("click", () => ctx.onBackToLobby());
  const btnRematch = root.querySelector("#btn-rematch");
  if (btnRematch) btnRematch.addEventListener("click", () => bootstrapHostMatch(true));

  const TARGET_ACTIONS = new Set(["suap", "antek_other", "petrus", "pungli", "kepo", "jilat_other"]);
  root.querySelectorAll(".act-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.action;
      if (TARGET_ACTIONS.has(action)) {
        ctx.selectedTargetAction = action;
        renderGame();
      } else {
        sendMove("action", { action });
      }
    });
  });

  const btnCancelTarget = root.querySelector("#btn-cancel-target");
  if (btnCancelTarget) btnCancelTarget.addEventListener("click", () => { ctx.selectedTargetAction = null; renderGame(); });

  root.querySelectorAll(".target-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = ctx.selectedTargetAction;
      ctx.selectedTargetAction = null;
      sendMove("action", { action, targetUid: btn.dataset.target });
    });
  });

  const btnCh = root.querySelector("#btn-challenge");
  if (btnCh) btnCh.addEventListener("click", () => sendMove("challenge"));
  const btnPass = root.querySelector("#btn-pass");
  if (btnPass) btnPass.addEventListener("click", () => sendMove("pass"));
  root.querySelectorAll(".btn-block-role").forEach((btn) => {
    btn.addEventListener("click", () => sendMove("block", { role: btn.dataset.role }));
  });

  root.querySelectorAll("[data-card-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.cardIdx);
      if (game.phase === "choose_loss" && game.loss?.targetUid === ctx.uid) {
        sendMove("lose_card", { cardIndex: idx });
      } else if (game.phase === "examine_target_choose" && game.pending?.targetUid === ctx.uid) {
        sendMove("examine_show", { cardIndex: idx });
      } else if (game.phase === "antek_choose_self" && game.pending?.actorUid === ctx.uid) {
        sendMove("antek_pick", { cardIndex: idx });
      }
    });
  });

  root.querySelectorAll("[data-antek-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sendMove("antek_pick", { cardIndex: Number(btn.dataset.antekIdx) });
    });
  });

  const keepCount = toArray(ctx.myPrivate.hand).length;
  root.querySelectorAll("[data-ex-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.exIdx);
      const pos = ctx.exchangeSelected.indexOf(idx);
      if (pos !== -1) ctx.exchangeSelected.splice(pos, 1);
      else if (ctx.exchangeSelected.length < keepCount) ctx.exchangeSelected.push(idx);
      else {
        ctx.exchangeSelected.shift();
        ctx.exchangeSelected.push(idx);
      }
      renderGame();
    });
  });
  const btnConfirmEx = root.querySelector("#btn-confirm-exchange");
  if (btnConfirmEx) btnConfirmEx.addEventListener("click", () => {
    sendMove("exchange_confirm", { indices: ctx.exchangeSelected.slice() });
  });

  const btnExReturn = root.querySelector("#btn-ex-return");
  if (btnExReturn) btnExReturn.addEventListener("click", () => sendMove("examine_decide", { decision: "return" }));
  const btnExSwap = root.querySelector("#btn-ex-swap");
  if (btnExSwap) btnExSwap.addEventListener("click", () => sendMove("examine_decide", { decision: "swap" }));
}
