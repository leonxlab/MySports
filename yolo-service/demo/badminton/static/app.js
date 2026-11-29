// Web demo bulu tangkis Peluit. JavaScript murni, tanpa build.
// Alur: pilih klip -> tandai 4 sudut lapangan -> analisis (detektor di server) -> Coach konfirmasi poin.
"use strict";

const $ = (sel) => document.querySelector(sel);
const COURT_L = 13.4;
const NET_Y = COURT_L / 2;
const WIDTH = { doubles: 6.1, singles: 5.18 };
const CORNER_LABELS = {
  doubles: ["1 dekat kiri (luar ganda)", "2 dekat kanan (luar ganda)", "3 jauh kanan (luar ganda)", "4 jauh kiri (luar ganda)"],
  singles: ["1 dekat kiri (garis tunggal)", "2 dekat kanan (garis tunggal)", "3 jauh kanan (garis tunggal)", "4 jauh kiri (garis tunggal)"],
};
const TEAM_NAME = { home: "Tim A", away: "Tim B" };
const other = (t) => (t === "home" ? "away" : "home");

const ui = {
  video: $("#video"),
  canvas: $("#overlay"),
  viewer: $("#viewer"),
  status: $("#status"),
  hint: $("#hint"),
  timeline: $("#timeline"),
  playhead: $("#playhead"),
  clock: $("#clock"),
  court: $("#court"),
  events: $("#events"),
  layout: $("#layout"),
};

const state = {
  meta: null, // {video_id, url, width, height, fps, duration_s}
  corners: [], // [[x, y]] piksel frame, urutan kontrak kalibrasi
  cornersLayout: null, // layout tempat sudut ditandai
  picking: false,
  analysis: null, // respons /api/analyze
  decisions: {}, // indeks usulan -> "confirmed" | "ignored"
  points: [], // [{team, ev}] poin terkonfirmasi, diputar ulang untuk skor
};

// ---------- Aturan skor ----------
// Port dari backend/src/modules/scoring/rules/badminton.ts (rally point, selisih 2, ada batas,
// best of 3). Di aplikasi asli skor dihitung backend; di demo dihitung di sini.
const CAPS = { 21: 30, 15: 21, 11: 15 };

function replay(points, ppg) {
  const s = { pts: { home: 0, away: 0 }, games: [], gamesWon: { home: 0, away: 0 }, server: "home", done: false };
  for (const { team: w } of points) {
    if (s.done) break;
    const l = other(w);
    s.pts[w] += 1;
    s.server = w; // pemenang rally melakukan servis berikutnya
    const won = (s.pts[w] >= ppg && s.pts[w] - s.pts[l] >= 2) || s.pts[w] >= CAPS[ppg];
    if (!won) continue;
    s.games.push({ ...s.pts });
    s.gamesWon[w] += 1;
    s.pts = { home: 0, away: 0 };
    s.done = Math.max(s.gamesWon.home, s.gamesWon.away) >= 2;
  }
  return s;
}

function renderScore() {
  const ppg = Number($("#ppg").value);
  const s = replay(state.points, ppg);
  for (const t of ["home", "away"]) {
    $(`#games-${t}`).textContent = s.games.length ? s.games.map((g) => g[t]).join(" ") : "-";
    $(`#pts-${t}`).textContent = s.pts[t];
  }
  const serve = $("#serve");
  serve.replaceChildren();
  if (s.done) {
    const winner = s.gamesWon.home > s.gamesWon.away ? "home" : "away";
    $("#match-state").textContent = `Match selesai: ${TEAM_NAME[winner]} menang ${s.gamesWon[winner]}-${s.gamesWon[other(winner)]} game.`;
    return;
  }
  // Servis dari kotak kanan bila skor server genap, kiri bila ganjil.
  const box = s.pts[s.server] % 2 === 0 ? "kanan" : "kiri";
  const strong = document.createElement("strong");
  strong.textContent = TEAM_NAME[s.server];
  serve.append("Servis: ", strong, ` dari kotak ${box}`);
  // Game point = satu rally lagi oleh tim itu memenangkan game (aturan yang sama dengan replay).
  const p = s.pts;
  const wouldWin = (t) => (p[t] + 1 >= ppg && p[t] + 1 - p[other(t)] >= 2) || p[t] + 1 >= CAPS[ppg];
  const gp = ["home", "away"].filter(wouldWin);
  $("#match-state").textContent =
    gp.length === 2 ? `Poin penentu ${p.home}-${p.away}: rally berikutnya menentukan game (batas ${CAPS[ppg]}).`
    : gp.length === 1 ? `Game point ${TEAM_NAME[gp[0]]}.`
    : p.home >= ppg - 1 && p.home === p.away ? `Deuce ${p.home}-${p.away}: harus selisih 2.`
    : "";
}

// ---------- Usulan AI ----------
// Kok jatuh selalu mengakhiri rally. Masuk di sisi X: X gagal mengembalikan, poin untuk lawan X.
// Keluar di sisi X: dipukul lawan X dan keluar, poin untuk X.
const suggestion = (ev) => (ev.payload.in_bounds ? other(ev.payload.side) : ev.payload.side);

function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  Object.assign(n, props);
  n.append(...children);
  return n;
}

function renderEvents() {
  const evs = state.analysis?.events ?? [];
  $("#ev-count").textContent = evs.length;
  $("#btn-accept-all").disabled = !evs.some((_, i) => !state.decisions[i]);
  ui.events.replaceChildren();
  if (!evs.length) {
    ui.events.append(el("li", { className: "empty", textContent: state.analysis ? "Tidak ada kok mendarat terdeteksi." : "Belum dianalisis." }));
    return;
  }
  evs.forEach((ev, i) => {
    const team = suggestion(ev);
    const decision = state.decisions[i];
    const inb = ev.payload.in_bounds;
    const head = el("div", { className: "meta" },
      el("strong", { textContent: `${inb ? "Masuk" : "Keluar"} · sisi ${TEAM_NAME[ev.payload.side]}` }),
      el("span", { className: "mono muted", textContent: fmt(ev.timestamp_ms / 1000) }));
    const why = el("div", { className: "small muted", textContent: `Keyakinan ${(ev.confidence * 100).toFixed(0)}% · usulan poin ${TEAM_NAME[team]}` });
    const done = el("div", { className: "small", textContent: decision === "confirmed" ? "✓ Dikonfirmasi" : decision === "ignored" ? "Diabaikan" : "" });
    const actions = el("div", { className: "actions" });
    const add = (label, fn, disabled = false) => {
      const b = el("button", { textContent: label, disabled });
      b.addEventListener("click", fn);
      actions.append(b);
    };
    add("Lihat", () => seek(ev.timestamp_ms / 1000));
    add(`Poin ${TEAM_NAME[team]}`, () => confirmPoint(i, team), Boolean(decision));
    add(`Poin ${TEAM_NAME[other(team)]}`, () => confirmPoint(i, other(team)), Boolean(decision));
    add("Abaikan", () => { state.decisions[i] = "ignored"; renderEvents(); }, Boolean(decision));
    ui.events.append(el("li", { className: `${inb ? "in" : "out"}${decision ? " done" : ""}` }, head, why, done, actions));
  });
}

function confirmPoint(i, team) {
  state.decisions[i] = "confirmed";
  state.points.push({ team, ev: i });
  renderEvents();
  renderScore();
}

// ---------- Peta lapangan (SVG, meter; sisi jauh di atas) ----------
const svgNS = "http://www.w3.org/2000/svg";
function svg(name, attrs, parent = ui.court) {
  const n = document.createElementNS(svgNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent.append(n);
  return n;
}
const sy = (y) => COURT_L - y;

function renderCourt(now = -1) {
  // Peta selalu digambar dengan sumbu lapangan ganda; layout tunggal digeser 0,46 m ke dalam.
  const layout = state.analysis?.layout ?? ui.layout.value;
  const ox = layout === "singles" ? 0.46 : 0;
  ui.court.replaceChildren();
  svg("rect", { x: -1.6, y: -2.6, width: 9.3, height: 18.6, fill: "#0b1016" });
  svg("rect", { x: 0, y: 0, width: 6.1, height: COURT_L, fill: "var(--court)" });
  const line = (x1, y1, x2, y2, w = 0.04) => svg("line", { x1, y1: sy(y1), x2, y2: sy(y2), stroke: "#f2f2f2", "stroke-width": w });
  line(0, 0, 6.1, 0); line(6.1, 0, 6.1, COURT_L); line(6.1, COURT_L, 0, COURT_L); line(0, COURT_L, 0, 0);
  line(0.46, 0, 0.46, COURT_L); line(5.64, 0, 5.64, COURT_L);
  line(0, NET_Y - 1.98, 6.1, NET_Y - 1.98); line(0, NET_Y + 1.98, 6.1, NET_Y + 1.98);
  line(0, 0.76, 6.1, 0.76); line(0, COURT_L - 0.76, 6.1, COURT_L - 0.76);
  line(3.05, 0, 3.05, NET_Y - 1.98); line(3.05, NET_Y + 1.98, 3.05, COURT_L);
  svg("line", { x1: -0.3, y1: sy(NET_Y), x2: 6.4, y2: sy(NET_Y), stroke: "#0b1016", "stroke-width": 0.12 });
  // Batas yang berlaku untuk masuk/keluar.
  svg("rect", { x: ox, y: 0, width: WIDTH[layout], height: COURT_L, fill: "none", stroke: "var(--ball)", "stroke-width": 0.06, "stroke-dasharray": "0.25 0.15" });
  const label = (text, y) => svg("text", { x: 3.05, y, "text-anchor": "middle", "font-size": 0.5, fill: "#8b98a5" }).append(text);
  label(`Tim B (jauh) · ${layout === "singles" ? "tunggal" : "ganda"}`, -1.8);
  label("Tim A (dekat kamera)", 15.5);

  for (const b of state.analysis?.landings ?? []) {
    const kind = b.in_bounds ? "in" : "out";
    const active = now >= 0 && Math.abs(now * 1000 - b.t_ms) < 600;
    const c = svg("circle", {
      cx: b.court_x + ox, cy: sy(b.court_y), r: active ? 0.38 : 0.22,
      fill: `var(--${kind})`, stroke: active ? "#fff" : "none", "stroke-width": 0.06,
      tabindex: 0, style: "cursor:pointer",
    });
    svg("title", {}, c).append(`${fmt(b.t_ms / 1000)} · ${kind === "in" ? "masuk" : "keluar"} · (${b.court_x.toFixed(2)}, ${b.court_y.toFixed(2)}) m`);
    c.addEventListener("click", () => seek(b.t_ms / 1000));
  }
}

// ---------- Overlay video ----------
function frameRect() {
  const cw = ui.canvas.clientWidth, ch = ui.canvas.clientHeight;
  const fw = state.meta?.width || 16, fh = state.meta?.height || 9;
  const scale = Math.min(cw / fw, ch / fh);
  return { scale, ox: (cw - fw * scale) / 2, oy: (ch - fh * scale) / 2 };
}
const toCanvas = (x, y, r) => [r.ox + x * r.scale, r.oy + y * r.scale];

function drawOverlay() {
  const c = ui.canvas;
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(c.clientWidth * dpr) || c.height !== Math.round(c.clientHeight * dpr)) {
    c.width = Math.round(c.clientWidth * dpr);
    c.height = Math.round(c.clientHeight * dpr);
  }
  const g = c.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, c.clientWidth, c.clientHeight);
  if (!state.meta) return;
  const r = frameRect();

  if (state.corners.length) {
    g.strokeStyle = "rgba(242,242,242,.9)";
    g.lineWidth = 2;
    g.setLineDash([6, 4]);
    g.beginPath();
    state.corners.forEach(([x, y], i) => (i ? g.lineTo(...toCanvas(x, y, r)) : g.moveTo(...toCanvas(x, y, r))));
    if (state.corners.length === 4) g.closePath();
    g.stroke();
    g.setLineDash([]);
    g.font = "12px system-ui";
    // Label pendek, diletakkan ke arah LUAR lapangan dari tiap sudut: sudut jauh berdekatan di
    // layar karena perspektif, label panjang di dalam saling menumpuk dan menutupi titik kok.
    state.corners.forEach(([x, y], i) => {
      const [cx, cy] = toCanvas(x, y, r);
      g.fillStyle = "#f2f2f2";
      g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
      const text = String(i + 1);
      const w = g.measureText(text).width + 8;
      const left = i === 0 || i === 3; // sudut kiri: label di kiri titik
      const tx = left ? cx - w - 8 : cx + 8;
      const ty = i < 2 ? cy + 4 : cy - 22; // sudut dekat: di bawah, sudut jauh: di atas
      g.fillStyle = "#000"; g.fillRect(tx, ty, w, 18);
      g.fillStyle = "#f2f2f2"; g.fillText(text, tx + 4, ty + 13);
    });
  }

  const a = state.analysis;
  if (!a) return;
  const now = ui.video.currentTime * 1000;

  const trail = a.track.filter((p) => p.t_ms <= now && p.t_ms >= now - 700);
  g.lineWidth = 3;
  for (let i = 1; i < trail.length; i++) {
    if (trail[i].t_ms - trail[i - 1].t_ms > 150) continue; // jangan sambung melewati deteksi hilang
    const alpha = 1 - (now - trail[i].t_ms) / 700;
    g.strokeStyle = `rgba(242,242,242,${Math.max(alpha, 0.1)})`;
    g.beginPath();
    g.moveTo(...toCanvas(trail[i - 1].x, trail[i - 1].y, r));
    g.lineTo(...toCanvas(trail[i].x, trail[i].y, r));
    g.stroke();
  }
  const cur = trail.at(-1);
  if (cur && now - cur.t_ms < 80) {
    const [cx, cy] = toCanvas(cur.x, cur.y, r);
    g.strokeStyle = "#f2f2f2"; g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, 11, 0, Math.PI * 2); g.stroke();
  }

  for (const b of a.landings) {
    const age = now - b.t_ms;
    if (age < 0 || age > 2000) continue;
    const color = b.in_bounds ? "63,185,80" : "248,81,73";
    const [cx, cy] = toCanvas(b.x, b.y, r);
    const k = 1 - age / 2000;
    g.strokeStyle = `rgba(${color},${k})`;
    g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, 10 + (1 - k) * 20, 0, Math.PI * 2); g.stroke();
    g.fillStyle = `rgba(${color},${k})`;
    g.font = "bold 13px system-ui";
    g.fillText(b.in_bounds ? "MASUK" : "KELUAR", cx + 16, cy + 24);
  }
}

// ---------- Timeline ----------
function renderTimeline() {
  ui.timeline.querySelectorAll(".mark").forEach((m) => m.remove());
  const dur = ui.video.duration || state.meta?.duration_s || 0;
  if (!dur) return;
  for (const b of state.analysis?.landings ?? []) {
    const kind = b.in_bounds ? "in" : "out";
    const m = el("button", { className: `mark ${kind}`, title: `${fmt(b.t_ms / 1000)} · ${kind === "in" ? "masuk" : "keluar"}` });
    m.style.left = `${(b.t_ms / 1000 / dur) * 100}%`;
    m.setAttribute("aria-label", m.title);
    m.addEventListener("click", (e) => { e.stopPropagation(); seek(b.t_ms / 1000); });
    ui.timeline.append(m);
  }
}

function tick() {
  const dur = ui.video.duration || 0;
  ui.playhead.style.left = dur ? `${(ui.video.currentTime / dur) * 100}%` : "0";
  ui.clock.textContent = fmt(ui.video.currentTime);
  drawOverlay();
  renderCourt(ui.video.currentTime);
  if (!ui.video.paused && !ui.video.ended) requestAnimationFrame(tick);
}

function seek(t) {
  ui.video.pause();
  ui.video.currentTime = Math.max(t - 0.8, 0); // mundur supaya kok terlihat jatuh
  ui.video.play();
}

function fmt(sec) {
  const m = Math.floor(sec / 60);
  return `${m}:${(sec - m * 60).toFixed(1).padStart(4, "0")}`;
}

// ---------- Alur ----------
const setStatus = (text) => { ui.status.textContent = text; };

async function api(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail || `${res.status} ${res.statusText}`);
  return body;
}

function loadVideo(meta, corners = [], layout = null) {
  state.meta = meta;
  state.corners = corners;
  state.cornersLayout = corners.length ? layout : null;
  if (layout) ui.layout.value = layout;
  state.analysis = null;
  state.decisions = {};
  state.points = [];
  ui.viewer.classList.remove("empty");
  ui.video.src = meta.url;
  $("#btn-corners").disabled = false;
  $("#btn-play").disabled = false;
  $("#btn-analyze").disabled = corners.length !== 4;
  renderEvents(); renderScore(); renderCourt(); renderTimeline();
  ui.video.addEventListener("loadeddata", tick, { once: true });
}

async function analyze() {
  if (state.corners.length !== 4) return;
  stopPicking();
  $("#btn-analyze").disabled = true;
  setStatus("Menganalisis…");
  try {
    const a = await api(`/api/analyze/${state.meta.video_id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ corners: state.corners, layout: state.cornersLayout }),
    });
    state.analysis = a;
    state.decisions = {};
    state.points = [];
    const outs = a.landings.filter((b) => !b.in_bounds).length;
    setStatus(`Selesai ${a.elapsed_s} dtk · ${a.tracker} · kok terlihat di ${a.track.length}/${a.frames} frame · ${a.landings.length} kok mendarat (${a.landings.length - outs} masuk, ${outs} keluar).`);
    renderEvents(); renderScore(); renderCourt(); renderTimeline(); tick();
    ui.video.currentTime = 0;
    ui.video.play();
  } catch (e) {
    setStatus(`Gagal: ${e.message}`);
  } finally {
    $("#btn-analyze").disabled = false;
  }
}

function startPicking() {
  state.picking = true;
  state.corners = [];
  state.cornersLayout = ui.layout.value;
  state.analysis = null;
  ui.video.pause();
  ui.viewer.classList.add("picking");
  $("#btn-corners").classList.add("active");
  ui.hint.hidden = false;
  ui.hint.textContent = `Klik sudut lapangan: ${CORNER_LABELS[state.cornersLayout][0]}.`;
  $("#btn-analyze").disabled = true;
  renderEvents(); renderCourt(); renderTimeline(); drawOverlay();
}

function stopPicking() {
  state.picking = false;
  ui.viewer.classList.remove("picking");
  $("#btn-corners").classList.remove("active");
  ui.hint.hidden = true;
}

ui.canvas.addEventListener("click", (e) => {
  if (!state.picking || !state.meta) {
    if (state.meta) ui.video.paused ? ui.video.play() : ui.video.pause();
    return;
  }
  const rect = ui.canvas.getBoundingClientRect();
  const r = frameRect();
  const x = (e.clientX - rect.left - r.ox) / r.scale;
  const y = (e.clientY - rect.top - r.oy) / r.scale;
  if (x < 0 || y < 0 || x > state.meta.width || y > state.meta.height) return;
  state.corners.push([x, y]);
  drawOverlay();
  const labels = CORNER_LABELS[state.cornersLayout];
  if (state.corners.length < 4) {
    ui.hint.textContent = `Klik sudut lapangan: ${labels[state.corners.length]}.`;
  } else {
    stopPicking();
    $("#btn-analyze").disabled = false;
    setStatus("Sudut lengkap. Tekan Analisis.");
  }
});

// Ganti tunggal/ganda: sudut yang sudah ditandai milik layout lain, jadi harus ditandai ulang.
ui.layout.addEventListener("change", () => {
  renderCourt();
  if (!state.meta) return;
  if (state.corners.length === 4 && state.cornersLayout !== ui.layout.value) {
    setStatus(`Layout ${ui.layout.value === "singles" ? "tunggal" : "ganda"}: tandai ulang 4 sudut ${ui.layout.value === "singles" ? "garis tunggal" : "luar ganda"}.`);
    startPicking();
  }
});

ui.timeline.addEventListener("click", (e) => {
  const dur = ui.video.duration;
  if (!dur) return;
  const rect = ui.timeline.getBoundingClientRect();
  ui.video.currentTime = ((e.clientX - rect.left) / rect.width) * dur;
  tick();
});

ui.video.addEventListener("play", () => { $("#btn-play").textContent = "❚❚"; tick(); });
ui.video.addEventListener("pause", () => { $("#btn-play").textContent = "▶"; tick(); });
ui.video.addEventListener("seeked", tick);
ui.video.addEventListener("loadedmetadata", renderTimeline);
window.addEventListener("resize", drawOverlay);

$("#btn-play").addEventListener("click", () => (ui.video.paused ? ui.video.play() : ui.video.pause()));
$("#btn-corners").addEventListener("click", startPicking);
$("#btn-analyze").addEventListener("click", analyze);
$("#ppg").addEventListener("change", renderScore);
$("#btn-undo").addEventListener("click", () => {
  const last = state.points.pop();
  if (last && last.ev !== null) delete state.decisions[last.ev];
  renderEvents(); renderScore();
});
$("#btn-accept-all").addEventListener("click", () => {
  (state.analysis?.events ?? []).forEach((ev, i) => {
    if (!state.decisions[i]) {
      state.decisions[i] = "confirmed";
      state.points.push({ team: suggestion(ev), ev: i });
    }
  });
  renderEvents(); renderScore();
});
document.querySelectorAll("[data-point]").forEach((b) =>
  b.addEventListener("click", () => { state.points.push({ team: b.dataset.point, ev: null }); renderScore(); }),
);

$("#btn-sample").addEventListener("click", async () => {
  setStatus("Menyiapkan klip contoh…");
  try {
    const s = await api("/api/sample");
    loadVideo(s, s.corners, s.layout);
    setStatus("Klip contoh siap, sudut lapangan ganda sudah ditandai.");
    await analyze();
  } catch (e) {
    setStatus(`Gagal: ${e.message}`);
  }
});

$("#file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  setStatus(`Mengunggah ${file.name} (${(file.size / 2 ** 20).toFixed(1)} MB)…`);
  try {
    const meta = await api("/api/upload", { method: "POST", headers: { "content-type": file.type || "video/mp4" }, body: file });
    loadVideo(meta);
    setStatus(`${file.name}: ${meta.width}x${meta.height}, ${meta.duration_s.toFixed(1)} dtk. Pilih tunggal/ganda, lalu tandai 4 sudut.`);
    startPicking();
  } catch (err) {
    setStatus(`Gagal: ${err.message}`);
  }
});

api("/api/info")
  .then((i) => {
    $("#device").textContent = i.gpu?.cuda ? `GPU: ${i.gpu.name}` : `Perangkat: ${i.device}`;
    $("#tracker").textContent = `Pelacak: ${i.tracker}`;
  })
  .catch(() => { $("#device").textContent = "server tidak terjangkau"; });
renderEvents(); renderScore(); renderCourt();
