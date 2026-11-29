/**
 * Demo padel: memutar satu match dari kejadian rally memakai aturan skor asli (`padelRules`).
 *
 * Alur yang diperagakan:
 *   1. yolo-service mengusulkan kejadian `ball_landed` (bentuknya mengikuti contracts/detection-event.schema.json)
 *   2. Coach mengonfirmasi, kejadian menjadi `point` untuk tim pemenang rally
 *   3. backend menghitung poin, game, dan set dengan `replay()` (fungsi murni, tanpa DB)
 *
 * Jalankan dari folder backend:
 *   npx tsx scripts/padel-demo.ts            # skor biasa (advantage)
 *   npx tsx scripts/padel-demo.ts --golden   # golden point (noAd)
 *   npx tsx scripts/padel-demo.ts --seed=7   # rally acak lain
 */
import { padelRules } from "../src/modules/scoring/rules/padel";
import {
  mergeRuleSettings,
  replay,
  type ScoreEvent,
  type Team,
} from "../src/modules/scoring/rules/types";

const args = process.argv.slice(2);
const golden = args.includes("--golden");
const seed = Number(args.find((a) => a.startsWith("--seed="))?.split("=")[1] ?? 42);

// Generator acak yang bisa diulang (mulberry32), supaya demo selalu sama untuk seed yang sama.
function rng(s: number) {
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = rng(seed);
const settings = mergeRuleSettings(padelRules.defaults, { noAd: golden });

interface Detail {
  games: Record<Team, number>;
  sets: { home: number; away: number }[];
  setsWon: Record<Team, number>;
  tiebreak: boolean;
  pointLabel: Record<Team, string>;
}

/** Usulan AI: bola mendarat di sisi tim yang gagal membalas, jadi lawannya memenangkan rally. */
function aiSuggestion(winner: Team, tMs: number) {
  return {
    type: "ball_landed" as const,
    timestamp_ms: tMs,
    confidence: Number((0.8 + rand() * 0.19).toFixed(2)),
    payload: { in_bounds: true, side: winner === "home" ? "away" : "home" },
  };
}

const mmss = (ms: number) =>
  `${String(Math.floor(ms / 60000)).padStart(2, "0")}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

console.log(`\n  PELUIT - demo padel (${golden ? "golden point" : "advantage"}, seed ${seed})`);
console.log("  Home = Tim A (2 pemain)   Away = Tim B (2 pemain)\n");

const events: ScoreEvent[] = [];
let tMs = 0;
let state = padelRules.initial(settings);

while (!padelRules.isFinished(state, settings)) {
  const winner: Team = rand() < 0.55 ? "home" : "away"; // Tim A sedikit lebih kuat
  tMs += 4000 + Math.floor(rand() * 9000);
  const ai = aiSuggestion(winner, tMs);
  // Keyakinan rendah = Coach harus memeriksa dulu sebelum usulan dihitung.
  const review = ai.confidence < 0.85 ? "Coach cek" : "auto-OK ";

  events.push({ kind: "point", team: winner });
  state = replay(padelRules, events, settings);

  const d = state.detail as unknown as Detail;
  const done = d.sets.map((s) => `${s.home}-${s.away}`).join(" ") || "-";
  console.log(
    `  [${mmss(tMs)}] rally -> ${winner.padEnd(4)} | AI ${ai.confidence.toFixed(2)} ${review} | ` +
      `set ${done.padEnd(8)} | game ${d.games.home}-${d.games.away} | poin ${d.pointLabel.home}-${d.pointLabel.away}` +
      (d.tiebreak ? " (tiebreak)" : ""),
  );
}

const final = state.detail as unknown as Detail;
const champion = final.setsWon.home > final.setsWon.away ? "Tim A (home)" : "Tim B (away)";
console.log("\n  ==== SKOR AKHIR ====");
console.log(`  Set   : ${final.sets.map((s) => `${s.home}-${s.away}`).join("  ")}`);
console.log(
  `  Menang: ${champion} (${final.setsWon.home}-${final.setsWon.away} set, ${events.length} rally)\n`,
);

console.log("  Contoh event AI dari yolo-service ke backend:");
const sample = {
  ...aiSuggestion("home", 12500),
  sport: "padel",
  camera: "home",
  event_id: "<uuid5 deterministik>",
};
console.log(
  JSON.stringify(sample, null, 2)
    .split("\n")
    .map((l) => "  " + l)
    .join("\n"),
);
console.log();
