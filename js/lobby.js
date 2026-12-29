import {
  isReady,
  db,
  ensureAuth,
  ref,
  get,
  set,
  update,
  remove,
  onValue,
  onDisconnect,
  runTransaction,
  serverTimestamp
} from "./firebase.js";
import {
  PLATFORM_TITLE,
  MIN_PLAYERS,
  AVATAR_COLORS,
  GAMES,
  getGameById,
  getGameMaxPlayers
} from "./games-data.js";
import {
  mountCoupGame,
  unmountCoupGame,
  openHowToPlayModal
} from "./coup-ui.js";

const STORAGE_NAME_KEY = "meja_klasik_player_name";
const STORAGE_MUTE_KEY = "meja_klasik_muted";
const ROOM_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// ==================== DOM REFS ====================
const el = {
  brandTitleHome: document.getElementById("brand-title-home"),
  btnMute: document.getElementById("btn-mute"),
  configWarning: document.getElementById("config-warning"),

  screenHome: document.getElementById("screen-home"),
  screenLobby: document.getElementById("screen-lobby"),
  screenPlaying: document.getElementById("screen-playing"),

  inputName: document.getElementById("input-name"),
  btnCreateRoom: document.getElementById("btn-create-room"),
  inputRoomCode: document.getElementById("input-room-code"),
  btnJoinRoom: document.getElementById("btn-join-room"),

  lobbyRoomCode: document.getElementById("lobby-room-code"),
  btnCopyCode: document.getElementById("btn-copy-code"),
  lobbyPlayerCount: document.getElementById("lobby-player-count"),
  btnLobbyHowto: document.getElementById("btn-lobby-howto"),
  btnLeaveRoom: document.getElementById("btn-leave-room"),
  gameRoleHint: document.getElementById("game-role-hint"),
  dlcRoleHint: document.getElementById("dlc-role-hint"),
  playersCapHint: document.getElementById("players-cap-hint"),
  gamesGrid: document.getElementById("games-grid"),
  dlcSection: document.getElementById("dlc-section"),
  dlcGrid: document.getElementById("dlc-grid"),
  playersList: document.getElementById("players-list"),
  lobbyStatusHint: document.getElementById("lobby-status-hint"),
  btnToggleReady: document.getElementById("btn-toggle-ready"),
  btnStartGame: document.getElementById("btn-start-game"),

  coupRoot: document.getElementById("coup-root"),
  genericPlayingPanel: document.getElementById("generic-playing-panel"),
  playingGameTitle: document.getElementById("playing-game-title"),
  playingDlcs: document.getElementById("playing-dlcs"),
  playingPlayersList: document.getElementById("playing-players-list"),
  btnBackToLobby: document.getElementById("btn-back-to-lobby"),
  btnLeaveFromGame: document.getElementById("btn-leave-from-game"),

  kickModal: document.getElementById("kick-modal"),
  kickModalText: document.getElementById("kick-modal-text"),
  btnKickCancel: document.getElementById("btn-kick-cancel"),
  btnKickConfirm: document.getElementById("btn-kick-confirm"),

  toastContainer: document.getElementById("toast-container")
};

// ==================== STATE ====================
const state = {
  uid: null,
  roomCode: null,
  roomData: null,
  hasJoinedSelf: false,
  isLeaving: false,
  isTransferringHost: false,
  pendingKickUid: null,
  activeMatchKey: null,
  unsubRoom: null,
  unsubConnected: null,
  isMuted: localStorage.getItem(STORAGE_MUTE_KEY) === "1"
};

// ==================== AUDIO SFX ====================
const clickAudio = new Audio("assets/click.mp3");
clickAudio.preload = "auto";
clickAudio.volume = 0.65;

function playClick() {
  if (state.isMuted) return;
  try {
    clickAudio.currentTime = 0;
    const p = clickAudio.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    // Abaikan jika click.mp3 belum tersedia
  }
}

function updateMuteUI() {
  el.btnMute.textContent = state.isMuted ? "🔇" : "🔊";
}

// ==================== HELPERS ====================
function showScreen(target) {
  el.screenHome.classList.remove("active");
  el.screenLobby.classList.remove("active");
  el.screenPlaying.classList.remove("active");
  target.classList.add("active");
  window.scrollTo({ top: 0, behavior: "instant" });
}

function showToast(message, type = "info") {
  const div = document.createElement("div");
  div.className = `toast ${type === "error" ? "error" : ""}`;
  div.textContent = message;
  el.toastContainer.appendChild(div);
  setTimeout(() => div.remove(), 3200);
}

function getInitials(name) {
  const cleaned = (name || "?").trim().replace(/\s+/g, " ");
  const parts = cleaned.split(" ");
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function pickAvatarColor(seedStr) {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function generateRoomCode() {
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

function sortPlayers(playersObj) {
  if (!playersObj || typeof playersObj !== "object") return [];
  return Object.entries(playersObj).sort((a, b) => {
    const tA = Number(a[1]?.joinedAt) || 0;
    const tB = Number(b[1]?.joinedAt) || 0;
    if (tA !== tB) return tA - tB;
    return a[0].localeCompare(b[0]);
  });
}

function mapFirebaseError(err) {
  const code = err?.code || "";
  if (err?.message === "FIREBASE_NOT_CONFIGURED") {
    return "Isi dulu konfigurasi di js/firebase-config.js.";
  }
  if (code === "auth/operation-not-allowed") {
    return "Aktifkan Anonymous Auth di Firebase Console.";
  }
  if (code === "PERMISSION_DENIED" || code.includes("permission-denied")) {
    return "Akses ditolak. Cek Security Rules Realtime Database.";
  }
  return "Gagal terhubung ke server. Cek koneksi & config Firebase.";
}

function validateName() {
  const name = el.inputName.value.trim().replace(/\s+/g, " ");
  if (name.length < 2) {
    showToast("Nama minimal 2 karakter.", "error");
    el.inputName.focus();
    return null;
  }
  localStorage.setItem(STORAGE_NAME_KEY, name);
  return name;
}

function setHomeButtonsBusy(busy) {
  el.btnCreateRoom.disabled = busy;
  el.btnJoinRoom.disabled = busy;
}

// ==================== CLEANUP & LISTENERS ====================
function cleanupRoomListeners() {
  if (state.unsubRoom) {
    state.unsubRoom();
    state.unsubRoom = null;
  }
  if (state.unsubConnected) {
    state.unsubConnected();
    state.unsubConnected = null;
  }
}

function resetToHome(toastMsg = null, toastType = "info") {
  cleanupRoomListeners();
  unmountCoupGame();
  state.activeMatchKey = null;
  state.roomCode = null;
  state.roomData = null;
  state.hasJoinedSelf = false;
  state.isLeaving = false;
  state.isTransferringHost = false;
  closeKickModal();
  showScreen(el.screenHome);
  if (toastMsg) showToast(toastMsg, toastType);
}

function attachRoomListeners(roomCode) {
  cleanupRoomListeners();
  const roomRef = ref(db, `rooms/${roomCode}`);
  const playerRef = ref(db, `rooms/${roomCode}/players/${state.uid}`);
  const connectedRef = ref(db, ".info/connected");

  state.unsubConnected = onValue(connectedRef, (snap) => {
    if (snap.val() === true && state.roomCode === roomCode && !state.isLeaving) {
      onDisconnect(playerRef).remove().catch(() => {});
    }
  });

  state.unsubRoom = onValue(
    roomRef,
    (snapshot) => {
      if (state.isLeaving) return;

      if (!snapshot.exists()) {
        resetToHome("Room sudah ditutup.");
        return;
      }

      const data = snapshot.val();
      const players = data.players && typeof data.players === "object" ? data.players : {};

      if (players[state.uid]) {
        state.hasJoinedSelf = true;
      } else if (state.hasJoinedSelf) {
        resetToHome("Kamu dikeluarkan dari room.", "error");
        return;
      }

      state.roomData = data;

      const sorted = sortPlayers(players);
      if (sorted.length > 0 && (!data.hostId || !players[data.hostId])) {
        attemptAutoHostTransfer(roomCode);
      }

      renderRoomState();
    },
    (err) => {
      resetToHome(mapFirebaseError(err), "error");
    }
  );
}

async function attemptAutoHostTransfer(roomCode) {
  if (state.isTransferringHost) return;
  state.isTransferringHost = true;
  try {
    const roomRef = ref(db, `rooms/${roomCode}`);
    await runTransaction(roomRef, (currentRoom) => {
      if (!currentRoom || !currentRoom.players) return currentRoom;
      if (currentRoom.hostId && currentRoom.players[currentRoom.hostId]) {
        return currentRoom;
      }
      const sorted = sortPlayers(currentRoom.players);
      if (sorted.length > 0) {
        currentRoom.hostId = sorted[0][0];
      }
      return currentRoom;
    });
  } catch {
    // Akan dicoba ulang pada snapshot berikutnya
  } finally {
    state.isTransferringHost = false;
  }
}

// ==================== ROOM ACTIONS ====================
async function handleCreateRoom() {
  const name = validateName();
  if (!name) return;

  setHomeButtonsBusy(true);
  try {
    const user = await ensureAuth();
    state.uid = user.uid;

    let code = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = generateRoomCode();
      const existing = await get(ref(db, `rooms/${candidate}`));
      if (!existing.exists()) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      showToast("Gagal membuat kode room unik. Coba lagi.", "error");
      return;
    }

    const defaultGame = GAMES.find((g) => !g.comingSoon);
    const maxPlayers = getGameMaxPlayers(defaultGame, {});
    const roomRef = ref(db, `rooms/${code}`);
    const playerRef = ref(db, `rooms/${code}/players/${state.uid}`);

    await set(roomRef, {
      hostId: state.uid,
      status: "lobby",
      selectedGame: defaultGame.id,
      maxPlayers,
      createdAt: serverTimestamp(),
      players: {
        [state.uid]: {
          name,
          color: pickAvatarColor(state.uid),
          ready: false,
          joinedAt: serverTimestamp()
        }
      }
    });

    await onDisconnect(playerRef).remove();
    state.roomCode = code;
    state.hasJoinedSelf = true;
    state.isLeaving = false;
    attachRoomListeners(code);
    showScreen(el.screenLobby);
    showToast(`Room ${code} berhasil dibuat!`);
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  } finally {
    setHomeButtonsBusy(false);
  }
}

async function handleJoinRoom() {
  const name = validateName();
  if (!name) return;

  const code = el.inputRoomCode.value.toUpperCase().replace(/[^A-Z]/g, "");
  if (code.length !== 4) {
    showToast("Masukkan kode room 4 huruf.", "error");
    el.inputRoomCode.focus();
    return;
  }

  setHomeButtonsBusy(true);
  try {
    const user = await ensureAuth();
    state.uid = user.uid;

    const roomSnap = await get(ref(db, `rooms/${code}`));
    if (!roomSnap.exists()) {
      showToast(`Room ${code} tidak ditemukan.`, "error");
      return;
    }

    const room = roomSnap.val();
    const players = room.players && typeof room.players === "object" ? room.players : {};
    const alreadyInRoom = Boolean(players[state.uid]);
    const roomMax = getGameMaxPlayers(getGameById(room.selectedGame), room.selectedDlcs);

    if (room.status !== "lobby" && !alreadyInRoom) {
      showToast("Game di room ini sudah dimulai.", "error");
      return;
    }
    if (!alreadyInRoom && Object.keys(players).length >= roomMax) {
      showToast(`Room sudah penuh (maks ${roomMax} pemain).`, "error");
      return;
    }

    const playerRef = ref(db, `rooms/${code}/players/${state.uid}`);
    await set(playerRef, {
      name,
      color: pickAvatarColor(state.uid),
      ready: alreadyInRoom ? Boolean(players[state.uid].ready) : false,
      joinedAt: alreadyInRoom && players[state.uid].joinedAt
        ? players[state.uid].joinedAt
        : serverTimestamp()
    });

    await onDisconnect(playerRef).remove();
    state.roomCode = code;
    state.hasJoinedSelf = true;
    state.isLeaving = false;
    attachRoomListeners(code);
    showScreen(el.screenLobby);
    showToast(`Berhasil masuk ke room ${code}.`);
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  } finally {
    setHomeButtonsBusy(false);
  }
}

async function handleLeaveRoom() {
  if (!state.roomCode || !state.uid) {
    resetToHome();
    return;
  }

  state.isLeaving = true;
  const code = state.roomCode;
  const roomRef = ref(db, `rooms/${code}`);
  const playerRef = ref(db, `rooms/${code}/players/${state.uid}`);

  try {
    await onDisconnect(playerRef).cancel().catch(() => {});
    const snap = await get(roomRef);

    if (snap.exists()) {
      const data = snap.val();
      const players = data.players && typeof data.players === "object" ? data.players : {};
      const remaining = sortPlayers(players).filter(([uid]) => uid !== state.uid);

      if (remaining.length === 0) {
        await remove(ref(db, `gameSecrets/${code}`)).catch(() => {});
        await remove(roomRef);
      } else {
        const updates = { [`players/${state.uid}`]: null };
        if (data.hostId === state.uid) {
          updates.hostId = remaining[0][0];
        }
        await update(roomRef, updates);
      }
    }
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  } finally {
    resetToHome("Kamu keluar dari room.");
  }
}

async function handleSelectGame(gameId) {
  const room = state.roomData;
  if (!room || room.hostId !== state.uid) return;
  if (room.selectedGame === gameId) return;

  const game = getGameById(gameId);
  const nextMax = getGameMaxPlayers(game, {});
  const playerCount = Object.keys(room.players || {}).length;
  if (playerCount > nextMax) {
    showToast(`Terlalu banyak pemain untuk game ini (maks ${nextMax}).`, "error");
    return;
  }

  const players = room.players || {};
  const updates = {
    selectedGame: gameId,
    selectedDlcs: null,
    maxPlayers: nextMax
  };
  Object.keys(players).forEach((uid) => {
    updates[`players/${uid}/ready`] = false;
  });

  try {
    await update(ref(db, `rooms/${state.roomCode}`), updates);
    showToast("Game diganti. Semua pemain perlu Ready ulang.");
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  }
}

async function handleToggleDlc(dlcId) {
  const room = state.roomData;
  if (!room || room.hostId !== state.uid) return;

  const currentDlcs = room.selectedDlcs && typeof room.selectedDlcs === "object" ? { ...room.selectedDlcs } : {};
  const nextVal = !currentDlcs[dlcId];
  if (nextVal) currentDlcs[dlcId] = true;
  else delete currentDlcs[dlcId];

  const game = getGameById(room.selectedGame);
  const nextMax = getGameMaxPlayers(game, currentDlcs);
  const players = room.players || {};
  const playerCount = Object.keys(players).length;

  if (playerCount > nextMax) {
    showToast(`Pemain sedang ${playerCount} orang. Kick hingga maks ${nextMax} dulu sebelum mematikan DLC.`, "error");
    return;
  }

  const updates = {
    [`selectedDlcs/${dlcId}`]: nextVal ? true : null,
    maxPlayers: nextMax
  };
  Object.keys(players).forEach((uid) => {
    updates[`players/${uid}/ready`] = false;
  });

  try {
    await update(ref(db, `rooms/${state.roomCode}`), updates);
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  }
}

async function handleToggleReady() {
  const room = state.roomData;
  if (!room || !room.players?.[state.uid]) return;

  const nextReady = !room.players[state.uid].ready;
  try {
    await update(ref(db, `rooms/${state.roomCode}/players/${state.uid}`), {
      ready: nextReady
    });
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  }
}

async function handleStartGame() {
  const room = state.roomData;
  if (!room || room.hostId !== state.uid) return;

  const entries = sortPlayers(room.players);
  if (entries.length < MIN_PLAYERS) {
    showToast(`Minimal ${MIN_PLAYERS} pemain untuk mulai.`, "error");
    return;
  }
  const allReady = entries.every(([, p]) => Boolean(p.ready));
  if (!allReady) {
    showToast("Semua pemain harus Ready dulu.", "error");
    return;
  }

  try {
    await update(ref(db, `rooms/${state.roomCode}`), {
      status: "playing",
      startedAt: serverTimestamp()
    });
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  }
}

async function handleBackToLobby() {
  const room = state.roomData;
  if (!room || room.hostId !== state.uid) return;

  const updates = {
    status: "lobby",
    game: null,
    inbox: null
  };
  Object.keys(room.players || {}).forEach((uid) => {
    updates[`players/${uid}/ready`] = false;
  });

  try {
    await remove(ref(db, `gameSecrets/${state.roomCode}`)).catch(() => {});
    await update(ref(db, `rooms/${state.roomCode}`), updates);
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  }
}

// ==================== KICK MODAL ====================
function openKickModal(targetUid, targetName) {
  state.pendingKickUid = targetUid;
  el.kickModalText.textContent = `Yakin ingin mengeluarkan "${targetName}" dari room ini?`;
  el.kickModal.classList.remove("hidden");
}

function closeKickModal() {
  state.pendingKickUid = null;
  el.kickModal.classList.add("hidden");
}

async function confirmKick() {
  const targetUid = state.pendingKickUid;
  closeKickModal();
  if (!targetUid || !state.roomData || state.roomData.hostId !== state.uid) return;

  try {
    await remove(ref(db, `rooms/${state.roomCode}/players/${targetUid}`));
    showToast("Pemain dikeluarkan dari room.");
  } catch (err) {
    showToast(mapFirebaseError(err), "error");
  }
}

// ==================== COPY ROOM CODE ====================
async function handleCopyCode() {
  if (!state.roomCode) return;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(state.roomCode);
    } else {
      const ta = document.createElement("textarea");
      ta.value = state.roomCode;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    showToast(`Kode ${state.roomCode} disalin!`);
  } catch {
    showToast(`Kode room: ${state.roomCode}`);
  }
}

// ==================== RENDERING ====================
function buildCoverElement({ title, subtitle, coverSrc, badgeText, badgeMuted, isSelected, isComingSoon, isLocked, onClick }) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "cover-card";
  if (isSelected) btn.classList.add("selected");
  if (isComingSoon) btn.classList.add("coming-soon");
  if (isLocked) btn.classList.add("locked");
  btn.disabled = Boolean(isComingSoon || isLocked);

  const media = document.createElement("div");
  media.className = "cover-media";

  const fallback = document.createElement("div");
  fallback.className = "cover-fallback";
  const fbTitle = document.createElement("strong");
  fbTitle.textContent = isComingSoon ? "?" : title;
  const fbSub = document.createElement("span");
  fbSub.textContent = isComingSoon ? "Segera Hadir" : "Cover 3:4";
  fallback.append(fbTitle, fbSub);
  media.appendChild(fallback);

  if (coverSrc) {
    const img = document.createElement("img");
    img.src = coverSrc;
    img.alt = title;
    img.loading = "lazy";
    img.addEventListener("load", () => {
      fallback.style.display = "none";
    });
    img.addEventListener("error", () => {
      img.remove();
    });
    media.appendChild(img);
  }

  if (badgeText) {
    const badge = document.createElement("span");
    badge.className = `cover-badge ${badgeMuted ? "badge-muted" : ""}`;
    badge.textContent = badgeText;
    media.appendChild(badge);
  }

  const info = document.createElement("div");
  info.className = "cover-info";
  const strong = document.createElement("strong");
  strong.textContent = title;
  const sub = document.createElement("span");
  sub.textContent = subtitle;
  info.append(strong, sub);

  btn.append(media, info);
  if (!btn.disabled && onClick) {
    btn.addEventListener("click", onClick);
  }
  return btn;
}

function renderPlayerItem(uid, player, { hostId, showStatus, canKick }) {
  const li = document.createElement("li");
  li.className = "player-row";
  if (uid === state.uid) li.classList.add("is-me");

  const left = document.createElement("div");
  left.className = "player-left";

  const avatar = document.createElement("div");
  avatar.className = "avatar-circle";
  avatar.style.backgroundColor = player.color || pickAvatarColor(uid);
  avatar.textContent = getInitials(player.name);

  const meta = document.createElement("div");
  meta.className = "player-meta";

  const nameEl = document.createElement("div");
  nameEl.className = "player-name";
  nameEl.textContent = player.name || "Pemain";

  const tags = document.createElement("div");
  tags.className = "player-tags";
  if (uid === hostId) {
    const hostTag = document.createElement("span");
    hostTag.className = "tag tag-host";
    hostTag.textContent = "👑 Host";
    tags.appendChild(hostTag);
  }
  if (uid === state.uid) {
    const meTag = document.createElement("span");
    meTag.className = "tag tag-me";
    meTag.textContent = "Kamu";
    tags.appendChild(meTag);
  }

  meta.append(nameEl);
  if (tags.childElementCount > 0) meta.append(tags);
  left.append(avatar, meta);
  li.appendChild(left);

  if (showStatus || canKick) {
    const right = document.createElement("div");
    right.className = "player-right";

    if (showStatus) {
      const pill = document.createElement("span");
      pill.className = `ready-pill ${player.ready ? "is-ready" : "not-ready"}`;
      pill.textContent = player.ready ? "✓ Ready" : "Belum";
      right.appendChild(pill);
    }

    if (canKick) {
      const kickBtn = document.createElement("button");
      kickBtn.type = "button";
      kickBtn.className = "btn-kick";
      kickBtn.textContent = "Kick";
      kickBtn.addEventListener("click", () => openKickModal(uid, player.name));
      right.appendChild(kickBtn);
    }

    li.appendChild(right);
  }

  return li;
}

function renderRoomState() {
  const room = state.roomData;
  if (!room) return;

  const isHost = room.hostId === state.uid;
  const playersEntries = sortPlayers(room.players);
  const selectedGame = getGameById(room.selectedGame);
  const selectedDlcs = room.selectedDlcs && typeof room.selectedDlcs === "object" ? room.selectedDlcs : {};
  const roomMax = getGameMaxPlayers(selectedGame, selectedDlcs);

  if (room.status === "playing") {
    showScreen(el.screenPlaying);

    if (selectedGame.id === "coup") {
      el.genericPlayingPanel.classList.add("hidden");
      el.coupRoot.classList.remove("hidden");

      const hasExpansion = Boolean(selectedDlcs["coup-expansion"]);
      const matchKey = `${state.roomCode}:${selectedGame.id}:${room.startedAt || "0"}`;
      if (state.activeMatchKey !== matchKey) {
        state.activeMatchKey = matchKey;
        mountCoupGame({
          container: el.coupRoot,
          roomCode: state.roomCode,
          uid: state.uid,
          initialHostId: room.hostId,
          playersEntries,
          hasExpansion,
          isMuted: () => state.isMuted,
          onBackToLobby: handleBackToLobby,
          onLeaveRoom: handleLeaveRoom
        });
      }
      return;
    }

    unmountCoupGame();
    state.activeMatchKey = null;
    el.coupRoot.classList.add("hidden");
    el.genericPlayingPanel.classList.remove("hidden");

    el.playingGameTitle.textContent = selectedGame.name;
    el.playingDlcs.innerHTML = "";
    const activeDlcs = (selectedGame.dlcs || []).filter((d) => selectedDlcs[d.id]);
    if (activeDlcs.length > 0) {
      activeDlcs.forEach((d) => {
        const badge = document.createElement("span");
        badge.className = "tag tag-host";
        badge.textContent = `+ ${d.name}`;
        el.playingDlcs.appendChild(badge);
      });
    } else {
      const badge = document.createElement("span");
      badge.className = "tag tag-me";
      badge.textContent = "Base Game";
      el.playingDlcs.appendChild(badge);
    }

    el.playingPlayersList.innerHTML = "";
    playersEntries.forEach(([uid, player]) => {
      el.playingPlayersList.appendChild(
        renderPlayerItem(uid, player, {
          hostId: room.hostId,
          showStatus: false,
          canKick: false
        })
      );
    });

    el.btnBackToLobby.classList.toggle("hidden", !isHost);
    return;
  }

  if (state.activeMatchKey) {
    unmountCoupGame();
    state.activeMatchKey = null;
  }

  showScreen(el.screenLobby);
  el.lobbyRoomCode.textContent = state.roomCode || "----";
  el.lobbyPlayerCount.textContent = `${playersEntries.length} / ${roomMax}`;
  el.playersCapHint.textContent = `${MIN_PLAYERS}–${roomMax} Pemain`;
  el.gameRoleHint.textContent = isHost ? "Ketuk untuk memilih" : "Dipilih oleh Host";
  el.dlcRoleHint.textContent = isHost ? "Opsional • Ketuk aktifkan" : "Diatur oleh Host";

  el.gamesGrid.innerHTML = "";
  GAMES.forEach((game) => {
    const isSelected = !game.comingSoon && game.id === selectedGame.id;
    el.gamesGrid.appendChild(
      buildCoverElement({
        title: game.name,
        subtitle: game.subtitle,
        coverSrc: game.cover,
        badgeText: game.comingSoon ? "Soon" : isSelected ? "Dipilih" : null,
        badgeMuted: game.comingSoon,
        isSelected,
        isComingSoon: game.comingSoon,
        isLocked: !isHost,
        onClick: () => handleSelectGame(game.id)
      })
    );
  });

  const dlcs = selectedGame.dlcs || [];
  if (dlcs.length > 0) {
    el.dlcSection.classList.remove("hidden");
    el.dlcGrid.innerHTML = "";
    dlcs.forEach((dlc) => {
      const active = Boolean(selectedDlcs[dlc.id]);
      el.dlcGrid.appendChild(
        buildCoverElement({
          title: dlc.name,
          subtitle: dlc.subtitle,
          coverSrc: dlc.cover,
          badgeText: active ? "Aktif" : "Nonaktif",
          badgeMuted: !active,
          isSelected: active,
          isComingSoon: false,
          isLocked: !isHost,
          onClick: () => handleToggleDlc(dlc.id)
        })
      );
    });
  } else {
    el.dlcSection.classList.add("hidden");
  }

  el.playersList.innerHTML = "";
  playersEntries.forEach(([uid, player]) => {
    el.playersList.appendChild(
      renderPlayerItem(uid, player, {
        hostId: room.hostId,
        showStatus: true,
        canKick: isHost && uid !== state.uid
      })
    );
  });

  const me = room.players?.[state.uid];
  const myReady = Boolean(me?.ready);
  el.btnToggleReady.textContent = myReady ? "Batal Ready" : "Ready";
  el.btnToggleReady.classList.toggle("is-ready", myReady);

  const notReadyCount = playersEntries.filter(([, p]) => !p.ready).length;
  const enoughPlayers = playersEntries.length >= MIN_PLAYERS;
  const allReady = notReadyCount === 0;

  if (isHost) {
    el.btnStartGame.classList.remove("hidden");
    el.btnStartGame.disabled = !(enoughPlayers && allReady);
  } else {
    el.btnStartGame.classList.add("hidden");
  }

  if (!enoughPlayers) {
    el.lobbyStatusHint.textContent = `Minimal ${MIN_PLAYERS} pemain untuk memulai (sekarang ${playersEntries.length}).`;
  } else if (!allReady) {
    el.lobbyStatusHint.textContent = `Menunggu ${notReadyCount} pemain menekan Ready...`;
  } else if (isHost) {
    el.lobbyStatusHint.textContent = "Semua pemain siap! Kamu bisa tekan Start Game.";
  } else {
    el.lobbyStatusHint.textContent = "Semua pemain siap! Menunggu Host memulai...";
  }
}

// ==================== INIT ====================
function init() {
  el.brandTitleHome.textContent = PLATFORM_TITLE;
  document.title = `${PLATFORM_TITLE} — Lobi Board Game`;
  updateMuteUI();

  const savedName = localStorage.getItem(STORAGE_NAME_KEY);
  if (savedName) el.inputName.value = savedName;

  if (!isReady) {
    el.configWarning.classList.remove("hidden");
  }

  document.addEventListener("click", (e) => {
    const clickable = e.target.closest("button");
    if (clickable && !clickable.disabled && clickable.id !== "btn-mute") {
      playClick();
    }
  });

  el.btnMute.addEventListener("click", () => {
    state.isMuted = !state.isMuted;
    localStorage.setItem(STORAGE_MUTE_KEY, state.isMuted ? "1" : "0");
    updateMuteUI();
    if (!state.isMuted) playClick();
  });

  el.inputRoomCode.addEventListener("input", () => {
    el.inputRoomCode.value = el.inputRoomCode.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  });

  el.btnCreateRoom.addEventListener("click", handleCreateRoom);
  el.btnJoinRoom.addEventListener("click", handleJoinRoom);
  el.btnCopyCode.addEventListener("click", handleCopyCode);
  el.btnLobbyHowto.addEventListener("click", () => openHowToPlayModal());
  el.btnLeaveRoom.addEventListener("click", handleLeaveRoom);
  el.btnLeaveFromGame.addEventListener("click", handleLeaveRoom);
  el.btnToggleReady.addEventListener("click", handleToggleReady);
  el.btnStartGame.addEventListener("click", handleStartGame);
  el.btnBackToLobby.addEventListener("click", handleBackToLobby);

  el.btnKickCancel.addEventListener("click", closeKickModal);
  el.btnKickConfirm.addEventListener("click", confirmKick);
  el.kickModal.addEventListener("click", (e) => {
    if (e.target === el.kickModal) closeKickModal();
  });
}

init();
