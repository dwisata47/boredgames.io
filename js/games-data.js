export const PLATFORM_TITLE = "MEJA KLASIK";
export const MIN_PLAYERS = 2;

export const AVATAR_COLORS = [
  "#8c3b2b",
  "#2f6347",
  "#385678",
  "#875b22",
  "#6e3c6b",
  "#4c6334",
  "#91472c",
  "#3b5d66",
  "#734039",
  "#465878"
];

export const GAMES = [
  {
    id: "coup",
    name: "Coup",
    subtitle: "2–6 Pemain • Bluffing & Intrik",
    cover: "assets/cover_coup.png",
    maxPlayers: 6,
    comingSoon: false,
    dlcs: [
      {
        id: "coup-expansion",
        name: "Coup Expansion",
        subtitle: "2–10 Pemain • Cepu, Partai & APBN",
        cover: "assets/cover_coup_expansion.png",
        maxPlayers: 10
      }
    ]
  },
  {
    id: "coming-soon-1",
    name: "Coming Soon",
    subtitle: "Game berikutnya segera hadir",
    cover: null,
    maxPlayers: 6,
    comingSoon: true,
    dlcs: []
  }
];

export function getGameById(gameId) {
  return GAMES.find((g) => g.id === gameId && !g.comingSoon) || GAMES[0];
}

export function getGameMaxPlayers(game, selectedDlcs = {}) {
  let max = Number(game?.maxPlayers) || 6;
  const dlcs = game?.dlcs || [];
  dlcs.forEach((dlc) => {
    if (selectedDlcs && selectedDlcs[dlc.id] && Number(dlc.maxPlayers) > max) {
      max = Number(dlc.maxPlayers);
    }
  });
  return max;
}
