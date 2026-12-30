// Animasi & suara kartu: hanya untuk kartu/angka yang berubah
const sfx = new Audio("assets/sfx_kartu.mp3");
sfx.preload = "auto";
const root = document.getElementById("coup-root");
let prev = null;

new MutationObserver(() => {
  const els = [...root.querySelectorAll(".coup-card, .mini-card, .table-slot-val")];
  if (!els.length) {
    if (!root.querySelector(".coup-shell")) prev = null;
    return;
  }
  const now = els.map((e, i) => `${i}|${e.textContent.trim()}|${e.classList.contains("open")}`);
  let cards = 0;
  els.forEach((e, i) => {
    if (prev?.includes(now[i])) return;
    if (e.classList.contains("table-slot-val")) return e.classList.add("fx-pop");
    e.style.animationDelay = `${Math.min(cards++, 6) * 70}ms`;
    e.classList.add("fx-deal");
  });
  prev = now;
  if (cards && localStorage.getItem("meja_klasik_muted") !== "1") {
    sfx.currentTime = 0;
    sfx.play().catch(() => {});
  }
}).observe(root, { childList: true, subtree: true });
