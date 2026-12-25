// Tests du moteur à partir des exemples du livret de règles.
// Lancer :  node tests/engine.test.js
const E = require("../js/engine.js");
const S = require("../js/solver.js");

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log("  ✓ " + name);
  else {
    failures++;
    console.log("  ✗ " + name + (detail ? "  → " + detail : ""));
  }
}

console.log("Table de réflexion (case SE, établie à la main)");
check("E → N", E.reflect("SE", "E") === "N");
check("O → E (face plate)", E.reflect("SE", "O") === "E");
check("N → S (face plate)", E.reflect("SE", "N") === "S");
check("S → O", E.reflect("SE", "S") === "O");
check("case pleine : demi-tour", E.reflect("P", "E") === "O");

console.log("Orientations");
check("grand triangle : 4 orientations", E.GEMS[0].orientations.length === 4);
check("losange : 1 orientation", E.GEMS[1].orientations.length === 1);
check("parallélogramme : 2 orientations (pas de miroir)", E.GEMS[2].orientations.length === 2);
check("petit triangle : 4 orientations", E.GEMS[3].orientations.length === 4);
check(
  "grand triangle tourné : hypoténuse à droite",
  JSON.stringify(E.GEMS[4].orientations[1].shape) ===
    JSON.stringify([[null, "SE"], ["SE", "P"], ["NE", "P"], [null, "NE"]]),
  JSON.stringify(E.GEMS[4].orientations[1].shape)
);

// Plateau de l'exemple « Déroulement de la partie » (page 1, 2e image)
// Ordre : W1 grand triangle blanc, W2 losange, R, J, B
const example = [
  [0, 6, 6], // grand triangle blanc, pointe en bas, G7-H10
  [0, 4, 1], // losange E2-F3
  [0, 1, 0], // parallélogramme rouge B1-B3
  [0, 6, 3], // triangle jaune G4-H5
  [1, 0, 7], // grand triangle bleu, hypoténuse verticale à droite, A8-D9
];
console.log("Exemple du livret");
const v = E.validate(example);
check("disposition valide", v.ok, v.errors.map((e) => e.message).join(" | "));
const r1 = E.trace(v.grid, "I");
check("rayon I → ressort rouge en I", r1.to === "I" && r1.color.name === "rouge", `${r1.color.name} en ${r1.to}`);
const r2 = E.trace(v.grid, "15");
check("rayon 15 → ressort violet clair en 8", r2.to === "8" && r2.color.name === "violet clair", `${r2.color.name} en ${r2.to}`);
const e2 = E.parseCell("E2");
check("Qu'y a-t-il en E2 ? → gemme blanche", E.queryCell(v.grid, e2.r, e2.c) === "W");
check("Qu'y a-t-il en A1 ? → rien", E.queryCell(v.grid, 0, 0) === null);

// Plateau des règles de placement (page 1, 1re image), cas d. : losange collé au rouge
console.log("Règles de placement");
const bad = [
  [1, 4, 8], // grand triangle blanc, hypoténuse verticale à droite, E9-H10
  [0, 5, 4], // losange F5-G6
  [0, 6, 5], // parallélogramme G6-G8 : partage la diagonale du losange
  [0, 1, 2], // jaune B3-C4
  [0, 0, 5], // bleu A6-B8
];
const vb = E.validate(bad);
check("losange + parallélogramme collés → refusé", !vb.ok && vb.errors.some((e) => e.code === "overlap" && e.gems.includes(1) && e.gems.includes(2)), JSON.stringify(vb.errors.map((e) => e.message)));
const sideBySide = [[0, 1, 0], null, [0, 0, 0], null, null]; // rouge A1-A3 posé sur le triangle blanc B1-C4
const vs = E.validate(sideBySide);
check("deux gemmes côte à côte → refusé", vs.errors.some((e) => e.code === "adjacent"), JSON.stringify(vs.errors));

console.log("Réversibilité des rayons sur 200 grilles aléatoires");
const rand = E.rng(42);
let reversible = true;
for (let i = 0; i < 200; i++) {
  const g = E.validate(E.randomLayout(rand)).grid;
  for (const label of E.LABELS) {
    const a = E.trace(g, label);
    const b = E.trace(g, a.to);
    if (b.to !== label || b.key !== a.key) reversible = false;
  }
}
check("aller-retour identique pour les 36 entrées", reversible);

console.log("Difficulté");
const d = S.estimateDifficulty(example, { seed: 1 });
check("estimation calculée", d.beams > 0 && d.level, JSON.stringify(d));
console.log("    → exemple du livret :", d.beams, "rayons,", d.cells, "question(s) de case, niveau", d.level, `(${d.candidates} alternatives testées, ${d.ms} ms)`);

console.log(failures ? `\n${failures} échec(s)` : "\nTous les tests passent.");
process.exit(failures ? 1 : 0);
