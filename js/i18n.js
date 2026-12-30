import { GANTI_NAMA } from "./games-data.js";
const LANGS = ["id", "en", "jv", "su", "mad", "jks"];
const LABELS = ["ID", "EN", "JW", "SD", "MD", "JKS"];
// Indonesia|Inggris|Jawa|Sunda|Madura|Jaksel  (# = angka)
const ROWS = `
RUANG PERMAINAN|GAME ROOM|PAPAN DOLANAN|ROHANGAN ULIN|KENNENGAN AMAIN|GAME SPACE
Kumpul, siapkan strategi, dan mulai permainan papan bersama teman.|Gather, plan your strategy, and play board games with friends.|Ngumpul, siapke strategi, lan dolanan bareng kanca.|Kumpul, siapkeun strategi, teras ulin bareng babaturan.|Akompol, siap-siap strategi, pas amain bareng kanca.|Kumpul, prepare strategi, terus langsung main bareng bestie.
Nama Pemain|Player Name|Jeneng Pemain|Ngaran Pamaen|Nyama Pamaen|Nama Player
Masukkan namamu...|Enter your name...|Lebokna jenengmu...|Asupkeun ngaran anjeun...|Maso'agi nyamana ba'na...|Drop nama lo...
Create Room Baru|Create New Room|Gawe Room Anyar|Jieun Room Anyar|Ghabay Room Anyar|Create Room Baru
atau gabung room|or join a room|utawa melu room|atawa gabung room|otaba noro' room|or join room aja
Join Room|Join Room|Melu Room|Asup Room|Maso' Room|Join Room
Kode Room|Room Code|Kode Room|Kode Room|Kode Room|Room Code
Salin|Copy|Salin|Salin|Salen|Copy
? Panduan|? Guide|? Tuntunan|? Pituduh|? Panduan|? Guide
Keluar|Leave|Metu|Kaluar|Kaluwar|Cabut
Pilih Board Game|Choose a Board Game|Pilih Board Game|Pilih Board Game|Pele Board Game|Pick Game-nya
Ekspansi / DLC|Expansion / DLC|Ekspansi / DLC|Ékspansi / DLC|Ekspansi / DLC|Expansion / DLC
Daftar Pemain|Players|Daftar Pemain|Daptar Pamaen|Daftar Pamaen|List Player
#–# Pemain|#–# Players|#–# Pemain|#–# Pamaen|#–# Pamaen|#–# Player
Ketuk untuk memilih|Tap to choose|Pencet kanggo milih|Toél pikeun milih|Pencet kaangguy mele|Tap buat pick
Dipilih oleh Host|Chosen by Host|Dipilih Host|Dipilih ku Host|Epele Host|Host yang pick
Dipilih|Selected|Kepilih|Kapilih|Epele|Picked
Aktif|On|Urip|Hurung|Odhi'|On
Nonaktif|Off|Mati|Pareum|Mate|Off
Kamu|You|Kowe|Anjeun|Ba'na|Lo
Belum|Not ready|Durung|Acan|Ghi' ta'|Belom
Batal Ready|Cancel Ready|Batal Siap|Bolay Siap|Burung Siap|Cancel Ready
Minimal # pemain untuk memulai (sekarang #).|Need at least # players to start (now #).|Paling ora # pemain kanggo miwiti (saiki #).|Sahenteuna # pamaen pikeun ngamimitian (ayeuna #).|Paling sakone' # pamaen kaangguy molae (sateya #).|Minimal # player buat start (sekarang #).
Menunggu # pemain menekan Ready...|Waiting for # players to be Ready...|Ngenteni # pemain mencet Ready...|Ngantosan # pamaen mencét Ready...|Ngantos # pamaen mencet Ready...|Waiting # orang lagi buat Ready...
Semua pemain siap! Kamu bisa tekan Start Game.|Everyone's ready! Press Start Game.|Kabeh wis siap! Pencet Start Game.|Sadayana siap! Pencét Start Game.|Kabbi la siap! Pencet Start Game.|All ready! Gas Start Game.
Semua pemain siap! Menunggu Host memulai...|Everyone's ready! Waiting for Host...|Kabeh wis siap! Ngenteni Host...|Sadayana siap! Ngantosan Host...|Kabbi la siap! Ngantos Host...|All ready! Nunggu Host nih...
Keluar Room|Leave Room|Metu Room|Kaluar Room|Kaluwar Room|Leave Room
Kembali ke Lobi|Back to Lobby|Bali menyang Lobi|Balik ka Lobi|Abali ka Lobi|Back ke Lobby
Tutup|Close|Tutup|Tutup|Totop|Close
`;
const dict = new Map(ROWS.trim().split("\n").map((l) => { const [k, ...v] = l.split("|"); return [k, v]; }));
let lang = localStorage.getItem("bg_lang");
if (!LANGS.includes(lang)) lang = "id";

const changed = Object.keys(GANTI_NAMA).filter((k) => GANTI_NAMA[k] !== k);
const renameRe = changed.length ? new RegExp(`\\b(${changed.join("|")})\\b`, "g") : null;

function translate(src) {
  const t = src.trim();
  const nums = t.match(/\d+/g) || [];
  const row = lang !== "id" && dict.get(t.replace(/\d+/g, "#"));
  let out = src;
  if (row) {
    let i = 0;
    out = src.replace(t, row[LANGS.indexOf(lang) - 1].replace(/#/g, () => nums[i++]));
  }
  return renameRe ? out.replace(renameRe, (m) => GANTI_NAMA[m]) : out;
}

const seen = new WeakMap();
function apply(node) {
  if (node.nodeType === 3) {
    if (node.parentElement?.closest(".player-name, script, style, .lang-select")) return;
    const rec = seen.get(node);
    const src = rec && rec.out === node.nodeValue ? rec.src : node.nodeValue;
    const out = translate(src);
    seen.set(node, { src, out });
    if (out !== node.nodeValue) node.nodeValue = out;
  } else node.childNodes.forEach(apply);
}

const input = document.getElementById("input-name");
const select = document.createElement("select");
select.className = "lang-select";
select.setAttribute("aria-label", "Bahasa");
LANGS.forEach((l, i) => select.add(new Option(LABELS[i], l)));
select.value = lang;
function refresh() {
  apply(document.body);
  input.placeholder = translate("Masukkan namamu...");
}
select.onchange = () => { lang = select.value; localStorage.setItem("bg_lang", lang); refresh(); };
document.body.appendChild(select);
refresh();
new MutationObserver((list) => list.forEach((m) => (m.type === "characterData" ? apply(m.target) : m.addedNodes.forEach(apply))))
  .observe(document.body, { childList: true, subtree: true, characterData: true });
