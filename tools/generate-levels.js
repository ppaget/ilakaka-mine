// Génère les mines du mode solo, classées par difficulté, dans js/levels.js.
// Lancer :  node tools/generate-levels.js  [nombre de mines testées]
const fs = require("fs");
const path = require("path");
const E = require("../js/engine.js");
const S = require("../js/solver.js");

const TESTED = Number(process.argv[2] || 700);
const PER_LEVEL = 15;
const HEAVY = { nearPairs: 12000, nearTriples: 6000, farPairs: 8000, randoms: 2000, refineTries: 120000, refineRounds: 12 };

const rand = E.rng(2026);
const buckets = Object.fromEntries(S.LEVELS.map((l) => [l.id, []]));
const t0 = Date.now();
for (let i = 0; i < TESTED; i++) {
  const layout = E.randomLayout(rand);
  const d = S.estimateDifficulty(layout, Object.assign({ seed: 1000 + i }, HEAVY));
  buckets[d.level].push({ layout, d });
  if ((i + 1) % 50 === 0) {
    const counts = Object.entries(buckets).map(([k, v]) => `${k} ${v.length}`).join(" · ");
    console.log(`${i + 1}/${TESTED}  (${Math.round((Date.now() - t0) / 1000)} s)  ${counts}`);
  }
  if (Object.values(buckets).every((b) => b.length >= PER_LEVEL * 2)) break;
}

const levels = [];
for (const lvl of S.LEVELS) {
  // Du plus facile au plus dur à l'intérieur de chaque niveau.
  const chosen = buckets[lvl.id].slice(0, PER_LEVEL).sort((a, b) => a.d.total - b.d.total || a.d.beams - b.d.beams);
  for (const { layout, d } of chosen) {
    levels.push({
      id: levels.length + 1,
      level: lvl.id,
      layout,
      beams: d.beams,
      cells: d.cells,
      total: d.total,
      sequence: d.sequence,
      cellSequence: d.cellSequence,
    });
  }
}

const out =
  "// Fichier généré par tools/generate-levels.js — ne pas modifier à la main.\n" +
  "// layout : [orientation, ligne, colonne] pour W1 (grand triangle blanc), W2 (losange), R, J, B.\n" +
  "(function (root) {\n  const LEVELS = " +
  JSON.stringify(levels) +
  ";\n  if (typeof module === \"object\" && module.exports) module.exports = LEVELS;\n  else root.ILAKAKA_LEVELS = LEVELS;\n})(typeof self !== \"undefined\" ? self : this);\n";
fs.writeFileSync(path.join(__dirname, "..", "js", "levels.js"), out);
console.log(`\n${levels.length} mines écrites dans js/levels.js`);
for (const lvl of S.LEVELS) console.log(`  ${lvl.name} : ${levels.filter((l) => l.level === lvl.id).length}`);
