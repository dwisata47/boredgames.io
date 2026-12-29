export const PLATFORM_TITLE = "MEJA KLASIK";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export const AVATAR_COLORS = [
  "#8c3b2b",
  "#2f6347",
  "#385678",
  "#875b22",
  "#6e3c6b",
  "#4c6334",
  "#91472c",
  "#3b5d66"
];

export const GAMES = [
  {
    id: "coup",
    name: "Coup",
    subtitle: "2–6 Pemain • Bluffing & Intrik",
    cover: "assets/cover_coup.png",
    comingSoon: false,
    dlcs: [
      {
        id: "coup-expansion",
        name: "Coup Expansion",
        subtitle: "Ekspansi peran & mekanik tambahan",
        cover: "assets/cover_coup_expansion.png"
      }
    ]
  },
  {
    id: "coming-soon-1",
    name: "Coming Soon",
    subtitle: "Game berikutnya segera hadir",
    cover: null,
    comingSoon: true,
    dlcs: []
  }
];
