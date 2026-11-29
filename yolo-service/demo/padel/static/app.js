// Web demo padel Peluit. JavaScript murni, tanpa build.
// Alur: pilih klip -> tandai 4 sudut lapangan -> analisis (YOLO di server) -> Coach konfirmasi usulan poin.
"use strict";

const $ = (sel) => document.querySelector(sel);
const COURT_W = 10;
const COURT_L = 20;
const CORNER_LABELS = ["1 dekat kiri", "2 dekat kanan", "3 jauh kanan", "4 jauh kiri"];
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
};

const state = {
  meta: null, // {video_id, url, width, height, fps, duration_s}
  corners: [], // [[x, y]] piksel frame, urutan kontrak kalibrasi
  picking: false,
  analysis: null, // respons /api/analyze
  decisions: {}, // indeks usulan -> "confirmed" | "ignored"
  points: [], // [{team, ev}] poin terkonfirmasi, diputar ulang untuk skor
};

// ---------- Aturan skor ----------
// Port dari backend/src/modules/scoring/rules/games-and-sets.ts (padel: 6 game, 2 set menang,
// tiebreak di 6-6 sampai 7). Di aplikasi asli skor dihitung backend; di demo dihitung di sini.
const RULES = { gamesPerSet: 6, setsToWin: 2, tiebreakAt: 6, tiebreakPoints: 7 };

function replay(points, noAd) {
  const s = { pts: { home: 0, away: 0 }, games: { home: 0, away: 0 }, sets: [], setsWon: { home: 0, away: 0 }, tiebreak: false };
  for (const { team: w } of points) {
    if (Math.max(s.setsWon.home, s.setsWon.away) >= RULES.setsToWin) break;
    const l = other(w);
    s.pts[w] += 1;
    const won = s.tiebreak
      ? s.pts[w] >= RULES.tiebreakPoints && s.pts[w] - s.pts[l] >= 2
      : noAd ? s.pts[w] >= 4 : s.pts[w] >= 4 && s.pts[w] - s.pts[l] >= 2;
    if (!won) continue;
    s.pts = { home: 0, away: 0 };
    s.games[w] += 1;
    const setWon = s.tiebreak || (s.games[w] >= RULES.gamesPerSet && s.games[w] - s.games[l] >= 2);
    if (setWon) {
      s.sets.push({ ...s.games });
      s.setsWon[w] += 1;
      s.games = { home: 0, away: 0 };
      s.tiebreak = false;
    } else {
      s.tiebreak = RULES.tiebreakAt !== null && s.games.home === RULES.tiebreakAt && s.games.away === RULES.tiebreakAt;
    }
  }
  return s;
}

function pointLabels(s, noAd) {
  if (s.tiebreak) return { home: String(s.pts.home), away: String(s.pts.away) };
  const { home, away } = s.pts;
  const L = ["0", "15", "30", "40"];
  if (home >= 3 && away >= 3 && !noAd) {
    if (home === away) return { home: "40", away: "40" };
    return home > away ? { home: "AD", away: "40" } : { home: "40", away: "AD" };
  }
  return { home: L[Math.min(home, 3)], away: L[Math.min(away, 3)] };
}

function renderScore() {
  const noAd = $("#golden").checked;
  const s = replay(state.points, noAd);
  const labels = pointLabels(s, noAd);
  for (const t of ["home", "away"]) {
    $(`#sets-${t}`).textContent = s.sets.length ? s.sets.map((x) => x[t]).join(" ") : "-";
    $(`#games-${t}`).textContent = s.games[t];
    $(`#pts-${t}`).textContent = labels[t];
  }
  const done = Math.max(s.setsWon.home, s.setsWon.away) >= RULES.setsToWin;
  const winner = s.setsWon.home > s.setsWon.away ? "home" : "away";
  $("#match-state").textContent = done
    ? `Match selesai: ${TEAM_NAME[winner]} menang ${s.setsWon[winner]}-${s.setsWon[other(winner)]} set.`
    : s.tiebreak ? "Tiebreak." : noAd && s.pts.home === 3 && s.pts.away === 3 ? "Golden point: rally berikutnya menentukan game." : "";
}

// ---------- Usulan AI ----------
// ball_landed di luar garis di sisi X: bola dipukul tim lawan X dan keluar, jadi poin untuk X.
// Di dalam garis di sisi X: pantulan sah; bila X gagal mengembalikan, poin untuk lawan X.
// Ini usulan, bukan keputusan. Coach bisa konfirmasi, membalik, atau mengabaikan.
function suggestion(ev) {
  const side = ev.payload.side;
  return ev.payload.in_bounds
    ? { team: other(side), why: `masuk di sisi ${TEAM_NAME[side]}; bila tidak dikembalikan` }
    : { team: side, why: `keluar di belakang ${TEAM_NAME[side]}` };
}

function renderEvents() {
  const evs = state.analysis?.events ?? [];
  $("#ev-count").textContent = evs.length;
  ui.events.replaceChildren();
  if (!evs.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = state.analysis ? "Tidak ada pantulan lantai terdeteksi." : "Belum dianalisis.";
    ui.events.append(li);
    return;
  }
  evs.forEach((ev, i) => {
    const sug = suggestion(ev);
    const decision = state.decisions[i];
    const li = document.createElement("li");
    li.className = `${ev.payload.in_bounds ? "in" : "out"}${decision ? " done" : ""}`;
    li.innerHTML = `
      <div class="meta">
        <strong>${ev.payload.in_bounds ? "Masuk" : "Keluar"} · sisi ${TEAM_NAME[ev.payload.side]}</strong>
        <span class="mono muted">${fmt(ev.timestamp_ms / 1000)}</span>
      </div>
      <div class="small muted">Keyakinan ${(ev.confidence * 100).toFixed(0)}% · usulan poin ${TEAM_NAME[sug.team]} (${sug.why})</div>
      <div class="small">${decision === "confirmed" ? "✓ Dikonfirmasi" : decision === "ignored" ? "Diabaikan" : ""}</div>`;
    const actions = document.createElement("div");
    actions.className = "actions";
    const add = (label, fn, disabled = false) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener("click", fn);
      actions.append(b);
    };
    add("Lihat", () => seek(ev.timestamp_ms / 1000));
    add(`Poin ${TEAM_NAME[sug.team]}`, () => confirmPoint(i, sug.team), Boolean(decision));
    add(`Poin ${TEAM_NAME[other(sug.team)]}`, () => confirmPoint(i, other(sug.team)), Boolean(decision));
    add("Abaikan", () => { state.decisions[i] = "ignored"; renderEvents(); }, Boolean(decision));
    li.append(actions);
    ui.events.append(li);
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
function el(name, attrs, parent = ui.court) {
  const n = document.createElementNS(svgNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent.append(n);
  return n;
}
const sy = (y) => COURT_L - y;

function renderCourt(now = -1) {
  ui.court.replaceChildren();
  el("rect", { x: -1.5, y: -3, width: 13, height: 26, fill: "#0b1016" });
  el("rect", { x: 0, y: 0, width: COURT_W, height: COURT_L, fill: "var(--court)", stroke: "#e6edf3", "stroke-width": 0.08 });
  const line = (x1, y1, x2, y2, extra = {}) =>
    el("line", { x1, y1: sy(y1), x2, y2: sy(y2), stroke: "#e6edf3", "stroke-width": 0.06, ...extra });
  line(0, 3.05, COURT_W, 3.05);
  line(0, 16.95, COURT_W, 16.95);
  line(5, 3.05, 5, 16.95);
  line(-0.3, 10, COURT_W + 0.3, 10, { stroke: "#0b1016", "stroke-width": 0.18 }); // jaring
  const label = (text, y) => el("text", { x: 5, y, "text-anchor": "middle", "font-size": 0.7, fill: "#8b98a5" }).append(text);
  label("Tim B (jauh)", -2.2);
  label("Tim A (dekat kamera)", 22.7);

  for (const b of state.analysis?.bounces ?? []) {
    const kind = !b.floor ? "wall" : b.in_bounds ? "in" : "out";
    const active = now >= 0 && Math.abs(now * 1000 - b.t_ms) < 400;
    const c = el("circle", {
      cx: b.court_x, cy: sy(b.court_y), r: active ? 0.55 : 0.32,
      fill: `var(--${kind})`, stroke: active ? "#fff" : "none", "stroke-width": 0.08,
      opacity: kind === "wall" ? 0.7 : 1, tabindex: 0, style: "cursor:pointer",
    });
    el("title", {}, c).append(`${fmt(b.t_ms / 1000)} · ${kind === "wall" ? "dinding (diabaikan)" : kind === "in" ? "masuk" : "keluar"} · (${b.court_x.toFixed(2)}, ${b.court_y.toFixed(2)}) m`);
    c.addEventListener("click", () => seek(b.t_ms / 1000));
  }
}

// ---------- Overlay video ----------
function frameRect() {
  // Posisi isi video di dalam elemen (object-fit: contain), dalam piksel CSS.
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

  // Poligon kalibrasi.
  if (state.corners.length) {
    g.strokeStyle = "rgba(227,216,74,.9)";
    g.lineWidth = 2;
    g.setLineDash([6, 4]);
    g.beginPath();
    state.corners.forEach(([x, y], i) => (i ? g.lineTo(...toCanvas(x, y, r)) : g.moveTo(...toCanvas(x, y, r))));
    if (state.corners.length === 4) g.closePath();
    g.stroke();
    g.setLineDash([]);
    g.font = "12px system-ui";
    state.corners.forEach(([x, y], i) => {
      const [cx, cy] = toCanvas(x, y, r);
      g.fillStyle = "#e3d84a";
      g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#000"; g.fillRect(cx + 7, cy - 16, g.measureText(CORNER_LABELS[i]).width + 8, 18);
      g.fillStyle = "#e3d84a"; g.fillText(CORNER_LABELS[i], cx + 11, cy - 3);
    });
  }

  const a = state.analysis;
  if (!a) return;
  const now = ui.video.currentTime * 1000;

  // Ekor lintasan 600 ms terakhir.
  const trail = a.track.filter((p) => p.t_ms <= now && p.t_ms >= now - 600);
  g.lineWidth = 3;
  for (let i = 1; i < trail.length; i++) {
    const alpha = 1 - (now - trail[i].t_ms) / 600;
    g.strokeStyle = `rgba(227,216,74,${Math.max(alpha, 0.1)})`;
    g.beginPath();
    g.moveTo(...toCanvas(trail[i - 1].x, trail[i - 1].y, r));
    g.lineTo(...toCanvas(trail[i].x, trail[i].y, r));
    g.stroke();
  }
  const cur = trail.at(-1);
  if (cur && now - cur.t_ms < 80) {
    const [cx, cy] = toCanvas(cur.x, cur.y, r);
    g.strokeStyle = "#e3d84a"; g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, 12, 0, Math.PI * 2); g.stroke();
  }

  // Titik pantul yang sudah lewat (memudar 1.5 detik).
  for (const b of a.bounces) {
    const age = now - b.t_ms;
    if (age < 0 || age > 1500) continue;
    const kind = !b.floor ? "wall" : b.in_bounds ? "in" : "out";
    const color = { in: "63,185,80", out: "248,81,73", wall: "139,152,165" }[kind];
    const [cx, cy] = toCanvas(b.x, b.y, r);
    const k = 1 - age / 1500;
    g.strokeStyle = `rgba(${color},${k})`;
    g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, 10 + (1 - k) * 18, 0, Math.PI * 2); g.stroke();
    g.fillStyle = `rgba(${color},${k})`;
    g.font = "bold 13px system-ui";
    // Label di bawah cincin: sesudah kontak bola selalu bergerak ke atas, jadi bawah tidak tertutup.
    g.fillText(kind === "wall" ? "DINDING" : kind === "in" ? "MASUK" : "KELUAR", cx + 14, cy + 26);
  }
}

// ---------- Timeline ----------
function renderTimeline() {
  ui.timeline.querySelectorAll(".mark").forEach((m) => m.remove());
  const dur = ui.video.duration || state.meta?.duration_s || 0;
  if (!dur) return;
  for (const b of state.analysis?.bounces ?? []) {
    const kind = !b.floor ? "wall" : b.in_bounds ? "in" : "out";
    const m = document.createElement("button");
    m.className = `mark ${kind}`;
    m.style.left = `${(b.t_ms / 1000 / dur) * 100}%`;
    m.title = `${fmt(b.t_ms / 1000)} · ${kind}`;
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
  // Mundur sedikit supaya pantulan terlihat terjadi, bukan sudah lewat.
  ui.video.currentTime = Math.max(t - 0.4, 0);
  ui.video.play();
}

function fmt(sec) {
  const m = Math.floor(sec / 60);
  return `${m}:${(sec - m * 60).toFixed(1).padStart(4, "0")}`;
}

// ---------- Alur ----------
function setStatus(text) { ui.status.textContent = text; }

async function api(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail || `${res.status} ${res.statusText}`);
  return body;
}

function loadVideo(meta, corners = []) {
  state.meta = meta;
  state.corners = corners;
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
  setStatus("Menganalisis dengan YOLO… (model dimuat saat analisis pertama)");
  try {
    const a = await api(`/api/analyze/${state.meta.video_id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ corners: state.corners }),
    });
    state.analysis = a;
    state.decisions = {};
    state.points = [];
    const floor = a.bounces.filter((b) => b.floor).length;
    setStatus(`Selesai ${a.elapsed_s} dtk · bola terlihat di ${a.track.length}/${a.frames} frame · ${floor} pantulan lantai, ${a.bounces.length - floor} dinding.`);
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
  state.analysis = null;
  ui.video.pause();
  ui.viewer.classList.add("picking");
  $("#btn-corners").classList.add("active");
  ui.hint.hidden = false;
  ui.hint.textContent = `Klik sudut lapangan: ${CORNER_LABELS[0]}.`;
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
  if (state.corners.length < 4) {
    ui.hint.textContent = `Klik sudut lapangan: ${CORNER_LABELS[state.corners.length]}.`;
  } else {
    stopPicking();
    $("#btn-analyze").disabled = false;
    setStatus("Sudut lengkap. Tekan Analisis.");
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
$("#golden").addEventListener("change", renderScore);
$("#btn-undo").addEventListener("click", () => {
  const last = state.points.pop();
  if (last && last.ev !== null) delete state.decisions[last.ev];
  renderEvents(); renderScore();
});
document.querySelectorAll("[data-point]").forEach((b) =>
  b.addEventListener("click", () => { state.points.push({ team: b.dataset.point, ev: null }); renderScore(); }),
);

$("#btn-sample").addEventListener("click", async () => {
  setStatus("Menyiapkan klip contoh…");
  try {
    const s = await api("/api/sample");
    loadVideo(s, s.corners);
    setStatus("Klip contoh siap, sudut lapangan sudah ditandai.");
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
    setStatus(`${file.name}: ${meta.width}x${meta.height}, ${meta.duration_s.toFixed(1)} dtk. Tandai 4 sudut lapangan.`);
    startPicking();
  } catch (err) {
    setStatus(`Gagal: ${err.message}`);
  }
});

api("/api/info")
  .then((i) => { $("#device").textContent = i.gpu?.cuda ? `GPU: ${i.gpu.name}` : `Perangkat: ${i.device}`; })
  .catch(() => { $("#device").textContent = "server tidak terjangkau"; });
renderEvents(); renderScore(); renderCourt();
