export const BANK_TOTAL_COINS = 50;
export const INITIAL_PLAYER_COINS = 2;

export const COUP_ASSETS = {
  tableBg: "assets/bg-coup.png", // pakai tanda hubung sesuai daftar asetmu
  cardBack: "assets/bk_coup.png",
  coin: "assets/koin_coup.png",
  apbn: "assets/apbn_coup.png"
};

// Jika gambar jk_coup.png & pb_coup.png terbalik, tinggal tukar nama filenya di bawah ini
export const PARTY_INFO = {
  pdi: {
    id: "pdi",
    name: "Partai PDI",
    shortName: "PDI",
    color: "#8d2424",
    accent: "#ff9b9b",
    image: "assets/jk_coup.png"
  },
  gerinda: {
    id: "gerinda",
    name: "Partai GERINDA",
    shortName: "GERINDA",
    color: "#9a6c1a",
    accent: "#ffe08c",
    image: "assets/pb_coup.png"
  }
};

export const ROLE_INFO = {
  admin: {
    id: "admin",
    name: "Admin",
    shortAction: "Suntikan Dana (+3)",
    blockText: "Counter Korupsi",
    color: "#5f2352",
    accent: "#f09cdd",
    icon: "💻",
    image: "assets/admin_coup.png"
  },
  agen: {
    id: "agen",
    name: "Agen",
    shortAction: "Petrus (3 koin)",
    blockText: "—",
    color: "#292d38",
    accent: "#e5766c",
    icon: "🕵",
    image: "assets/agen_coup.png"
  },
  mafia: {
    id: "mafia",
    name: "Mafia",
    shortAction: "Pungli (curi 2)",
    blockText: "Counter Pungli",
    color: "#1e476e",
    accent: "#7bc1ff",
    icon: "🕶",
    image: "assets/mafia_coup.png"
  },
  ambatukam: {
    id: "ambatukam",
    name: "Ambatukam",
    shortAction: "Shuffle Kabinet (2)",
    blockText: "Counter Pungli",
    color: "#2f5f3b",
    accent: "#90e3a1",
    icon: "🎭",
    image: "assets/amba_coup.png"
  },
  limbat: {
    id: "limbat",
    name: "Limbat",
    shortAction: "Pasif (tahan Petrus)",
    blockText: "Counter Petrus",
    color: "#6e2620",
    accent: "#ff9b8e",
    icon: "🛡",
    image: "assets/limbat_coup.png"
  },
  cepu: {
    id: "cepu",
    name: "Cepu",
    shortAction: "Shuffle Menteri / Kepo",
    blockText: "Counter Pungli",
    color: "#664917",
    accent: "#f6d275",
    icon: "👀",
    image: "assets/cepu_coup.png"
  }
};

export const ACTION_LABELS = {
  pajak: "Pajak (+1 koin)",
  korupsi: "Korupsi (+2 koin)",
  suap: "Suap (7 koin)",
  antek_self: "Antek-Antek Diri (1 koin)",
  antek_other: "Antek-Antek Lawan (2 koin)",
  suntikan_dana: "Suntikan Dana — Admin (+3)",
  petrus: "Petrus — Agen (3 koin)",
  shuffle_kabinet: "Shuffle Kabinet — Ambatukam",
  shuffle_menteri: "Shuffle Menteri — Cepu",
  pungli: "Pungli — Mafia (curi 2)",
  kepo: "Kepo — Cepu",
  jilat_self: "Jilat Diri (1 koin → APBN)",
  jilat_other: "Jilat Lawan (2 koin → APBN)",
  proyek: "Proyek (APBN • bukan Admin)"
};

export const TIMERS = {
  TURN_MS: 30000,
  RESPONSE_MS: 15000,
  CHOICE_MS: 20000
};

export function getDeckRoles(hasExpansion) {
  return [
    "admin",
    "agen",
    "mafia",
    "limbat",
    hasExpansion ? "cepu" : "ambatukam"
  ];
}

export function getCopiesPerRole(playerCount) {
  if (playerCount <= 6) return 3;
  if (playerCount <= 8) return 4;
  return 5;
}

export function getRoleName(roleId) {
  return ROLE_INFO[roleId]?.name || roleId || "?";
}

export function getPartyInfo(partyId) {
  return PARTY_INFO[partyId] || PARTY_INFO.pdi;
}

export function getPartyLabel(partyId) {
  return PARTY_INFO[partyId]?.name || "Partai";
}
