/*
 * Ilakaka Mine — moteur de jeu (logique pure, sans affichage).
 *
 * Fonctionne dans le navigateur (window.IlakakaEngine) et dans Node (require).
 *
 * Conventions
 * - Grille : 10 colonnes (1..10) x 8 lignes (A..H). Case (r, c) avec r = 0..7, c = 0..9.
 *   Une case se nomme "ligne + colonne", ex. "E4" = r 4, c 3.
 * - Bords (sens horaire) : 1..10 en haut, 11..18 à droite, R..I en bas, H..A à gauche.
 * - Type de case : "P" (pleine) ou demi-case triangulaire nommée par le coin de
 *   son angle droit : "NO", "NE", "SE", "SO".
 * - Directions : "N", "E", "S", "O".
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.IlakakaEngine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const W = 10;
  const H = 8;
  const ROWS = "ABCDEFGH";
  const BOTTOM = "IJKLMNOPQR"; // I sous la colonne 1 ... R sous la colonne 10

  const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], O: [-1, 0] };
  const OPPOSITE = { N: "S", S: "N", E: "O", O: "E" };

  // Côtés « pleins » (faces plates) de chaque type de case.
  const SIDES = {
    P: ["N", "E", "S", "O"],
    NO: ["N", "O"],
    NE: ["N", "E"],
    SE: ["S", "E"],
    SO: ["S", "O"],
  };
  // Miroirs diagonaux : "/" pour NO et SE, "\" pour NE et SO.
  const MIRROR_SLASH = { E: "N", N: "E", O: "S", S: "O" };
  const MIRROR_BACKSLASH = { E: "S", S: "E", O: "N", N: "O" };
  const DIAGONAL = { NO: MIRROR_SLASH, SE: MIRROR_SLASH, NE: MIRROR_BACKSLASH, SO: MIRROR_BACKSLASH };

  /** Direction de sortie d'un rayon qui arrive dans une case `type` en allant vers `dir`. */
  function reflect(type, dir) {
    const entrySide = OPPOSITE[dir];
    if (SIDES[type].includes(entrySide)) return OPPOSITE[dir]; // face plate : demi-tour
    return DIAGONAL[type][dir]; // hypoténuse : virage à 90°
  }

  // ---------------------------------------------------------------- Couleurs
  // Clé = lettres triées des couleurs touchées : B (bleu), J (jaune), R (rouge), W (blanc).
  const COLORS = {
    "": { name: "incolore", hex: "transparent" },
    W: { name: "blanc", hex: "#f5f3ee" },
    R: { name: "rouge", hex: "#e3262e" },
    J: { name: "jaune", hex: "#f7b12b" },
    B: { name: "bleu", hex: "#2f6ec4" },
    RW: { name: "rose", hex: "#f490b5" },
    JW: { name: "jaune clair", hex: "#fff08a" },
    BW: { name: "bleu clair", hex: "#8fc8f5" },
    JR: { name: "orange", hex: "#f27a1a" },
    BJ: { name: "vert", hex: "#2f9e44" },
    BR: { name: "violet", hex: "#7d3cb5" },
    BJR: { name: "noir", hex: "#16161a" },
    JRW: { name: "orange clair", hex: "#ffc58a" },
    BRW: { name: "violet clair", hex: "#c9a0e8" },
    BJW: { name: "vert clair", hex: "#a8e0a0" },
    BJRW: { name: "gris", hex: "#9a9ca3" },
  };
  const GEM_COLOR_NAMES = { W: "blanche", R: "rouge", J: "jaune", B: "bleue" };

  function mixKey(colorSet) {
    return Array.from(colorSet).sort().join("");
  }

  // ------------------------------------------------------------------ Gemmes
  const BIG_TRIANGLE = [
    ["NE", "P", "P", "NO"],
    [null, "NE", "NO", null],
  ];
  const GEMS = [
    { id: "W1", color: "W", name: "Grand triangle blanc", shape: BIG_TRIANGLE },
    { id: "W2", color: "W", name: "Losange blanc", shape: [["SE", "SO"], ["NE", "NO"]] },
    { id: "R", color: "R", name: "Parallélogramme rouge", shape: [["SE", "P", "NO"]] },
    { id: "J", color: "J", name: "Petit triangle jaune", shape: [["NE", "P"], [null, "NE"]] },
    { id: "B", color: "B", name: "Grand triangle bleu", shape: BIG_TRIANGLE },
  ];

  const ROTATE_TYPE = { P: "P", NO: "NE", NE: "SE", SE: "SO", SO: "NO" };

  /** Rotation de 90° dans le sens horaire. */
  function rotateShape(shape) {
    const h = shape.length;
    const w = shape[0].length;
    const out = [];
    for (let r = 0; r < w; r++) {
      out.push([]);
      for (let c = 0; c < h; c++) {
        const t = shape[h - 1 - c][r];
        out[r].push(t ? ROTATE_TYPE[t] : null);
      }
    }
    return out;
  }

  // Les gemmes ne se retournent pas (règle a : les lignes doivent rester visibles),
  // donc seules les rotations sont permises.
  for (const gem of GEMS) {
    const seen = new Set();
    gem.orientations = [];
    let s = gem.shape;
    for (let i = 0; i < 4; i++) {
      const key = JSON.stringify(s);
      if (!seen.has(key)) {
        seen.add(key);
        const cells = [];
        s.forEach((row, r) => row.forEach((t, c) => t && cells.push([r, c, t])));
        gem.orientations.push({ shape: s, h: s.length, w: s[0].length, cells });
      }
      s = rotateShape(s);
    }
  }

  /** Toutes les positions possibles d'une gemme : [o, r, c]. */
  function allPlacements(gemIndex) {
    const out = [];
    GEMS[gemIndex].orientations.forEach((o, oi) => {
      for (let r = 0; r + o.h <= H; r++) for (let c = 0; c + o.w <= W; c++) out.push([oi, r, c]);
    });
    return out;
  }

  // ---------------------------------------------------------------- Bords
  const LABELS = [];
  for (let i = 1; i <= 10; i++) LABELS.push(String(i));
  for (let i = 11; i <= 18; i++) LABELS.push(String(i));
  for (let i = 9; i >= 0; i--) LABELS.push(BOTTOM[i]);
  for (let i = 7; i >= 0; i--) LABELS.push(ROWS[i]);

  /** Point d'entrée : première case et direction. */
  function entryOf(label) {
    if (/^\d+$/.test(label)) {
      const n = Number(label);
      if (n >= 1 && n <= 10) return { r: 0, c: n - 1, dir: "S", side: "N" };
      if (n >= 11 && n <= 18) return { r: n - 11, c: W - 1, dir: "O", side: "E" };
    }
    const b = BOTTOM.indexOf(label);
    if (b >= 0) return { r: H - 1, c: b, dir: "N", side: "S" };
    const l = ROWS.indexOf(label);
    if (l >= 0) return { r: l, c: 0, dir: "E", side: "O" };
    throw new Error("Point d'entrée inconnu : " + label);
  }

  /** Étiquette du bord par lequel on sort quand on arrive en (r, c) hors grille. */
  function exitLabel(r, c) {
    if (c < 0) return ROWS[r];
    if (c >= W) return String(11 + r);
    if (r < 0) return String(c + 1);
    return BOTTOM[c];
  }

  function cellName(r, c) {
    return ROWS[r] + (c + 1);
  }
  function parseCell(name) {
    const m = /^([A-Ha-h])\s*(10|[1-9])$/.exec(String(name).trim());
    if (!m) return null;
    return { r: ROWS.indexOf(m[1].toUpperCase()), c: Number(m[2]) - 1 };
  }

  // --------------------------------------------------------------- Disposition
  // Une disposition (layout) est un tableau de 5 placements [o, r, c] (ou null),
  // dans l'ordre de GEMS.

  /** Construit la grille ; retourne { grid, errors }. */
  function buildGrid(layout) {
    const grid = Array.from({ length: H }, () => Array(W).fill(null));
    const errors = [];
    layout.forEach((p, g) => {
      if (!p) return;
      const [oi, r0, c0] = p;
      const o = GEMS[g].orientations[oi];
      for (const [dr, dc, t] of o.cells) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= H || c < 0 || c >= W) {
          errors.push({ code: "bounds", gems: [g] });
          continue;
        }
        if (grid[r][c]) errors.push({ code: "overlap", gems: [grid[r][c].g, g], cell: cellName(r, c) });
        else grid[r][c] = { t, g, color: GEMS[g].color };
      }
    });
    return { grid, errors };
  }

  /** Règle d : deux gemmes ne peuvent pas partager un côté. */
  function adjacencyErrors(grid) {
    const errors = [];
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const a = grid[r][c];
        if (!a) continue;
        if (c + 1 < W) {
          const b = grid[r][c + 1];
          if (b && b.g !== a.g && SIDES[a.t].includes("E") && SIDES[b.t].includes("O"))
            errors.push({ code: "adjacent", gems: [a.g, b.g], cell: cellName(r, c) });
        }
        if (r + 1 < H) {
          const b = grid[r + 1][c];
          if (b && b.g !== a.g && SIDES[a.t].includes("S") && SIDES[b.t].includes("N"))
            errors.push({ code: "adjacent", gems: [a.g, b.g], cell: cellName(r, c) });
        }
      }
    }
    return errors;
  }

  /** Règle e : chaque gemme doit être vue en premier depuis au moins un point du bord. */
  function hiddenGems(grid, gemCount) {
    const seen = new Set();
    for (const label of LABELS) {
      let { r, c, dir } = entryOf(label);
      const [dx, dy] = DIRS[dir];
      while (r >= 0 && r < H && c >= 0 && c < W) {
        if (grid[r][c]) {
          seen.add(grid[r][c].g);
          break;
        }
        r += dy;
        c += dx;
      }
    }
    const hidden = [];
    for (let g = 0; g < gemCount; g++) if (!seen.has(g)) hidden.push(g);
    return hidden;
  }

  /**
   * Valide une disposition complète ou partielle.
   * Retourne { ok, complete, errors: [{code, gems, cell, message}] }.
   */
  function validate(layout) {
    const { grid, errors } = buildGrid(layout);
    errors.push(...adjacencyErrors(grid));
    const complete = layout.length === GEMS.length && layout.every(Boolean);
    if (complete && errors.length === 0) {
      for (const g of hiddenGems(grid, GEMS.length)) errors.push({ code: "hidden", gems: [g] });
    }
    for (const e of errors) e.message = errorMessage(e);
    return { ok: errors.length === 0 && complete, complete, errors, grid };
  }

  function errorMessage(e) {
    const names = e.gems.map((g) => GEMS[g].name.toLowerCase());
    switch (e.code) {
      case "bounds":
        return `Le ${names[0]} dépasse du plateau.`;
      case "overlap":
        return `Le ${names[1]} chevauche le ${names[0]} (case ${e.cell}).`;
      case "adjacent":
        return `Le ${names[0]} et le ${names[1]} se touchent par un côté (près de ${e.cell}) : seul un contact par un coin est permis.`;
      case "hidden":
        return `Le ${names[0]} est entièrement caché derrière d'autres gemmes, quel que soit le bord.`;
      default:
        return "Disposition invalide.";
    }
  }

  // ------------------------------------------------------------------ Rayons
  /**
   * Trace un rayon dans la grille.
   * Retourne { from, to, key, color, path } ; path = points [x, y] en unités de case
   * (0,0 = coin haut-gauche du plateau) pour le dessin.
   */
  function trace(grid, label) {
    const e = entryOf(label);
    let { r, c, dir } = e;
    const colors = new Set();
    const path = [edgePoint(r, c, OPPOSITE[dir])];
    for (let steps = 0; steps < 1000; steps++) {
      if (r < 0 || r >= H || c < 0 || c >= W) {
        const [dx, dy] = DIRS[dir];
        const lr = r - dy;
        const lc = c - dx;
        path.push(edgePoint(lr, lc, dir));
        return finish(label, exitLabel(r, c), colors, path);
      }
      const cell = grid[r][c];
      if (cell) {
        if (cell.color) colors.add(cell.color);
        const out = reflect(cell.t, dir);
        if (out === OPPOSITE[dir]) path.push(edgePoint(r, c, OPPOSITE[dir])); // rebond sur une face plate
        else path.push([c + 0.5, r + 0.5]); // virage sur la diagonale
        dir = out;
      }
      const [dx, dy] = DIRS[dir];
      r += dy;
      c += dx;
    }
    throw new Error("Rayon en boucle (impossible en théorie)");
  }

  function edgePoint(r, c, side) {
    const x = c + 0.5;
    const y = r + 0.5;
    if (side === "N") return [x, r];
    if (side === "S") return [x, r + 1];
    if (side === "E") return [c + 1, y];
    return [c, y];
  }

  function finish(from, to, colors, path) {
    const key = mixKey(colors);
    return { from, to, key, color: COLORS[key], path };
  }

  /** Question « Qu'y a-t-il en E4 ? » → null (rien) ou lettre de couleur. */
  function queryCell(grid, r, c) {
    const cell = grid[r][c];
    return cell ? cell.color : null;
  }

  function answerText(result) {
    const nm = result.color.name;
    return `ressort ${nm} en ${result.to}`;
  }
  function cellAnswerText(color) {
    return color ? `une gemme ${GEM_COLOR_NAMES[color]}` : "rien";
  }

  /** Signature d'une disposition (pour comparer deux grilles). */
  function signature(grid) {
    let s = "";
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const cell = grid[r][c];
      s += cell ? cell.t + cell.color + "," : ".,";
    }
    return s;
  }

  /** Compare une proposition à la solution ; retourne { correct, wrongCells: [[r,c],...] }. */
  function compare(guessLayout, solutionLayout) {
    const a = buildGrid(guessLayout).grid;
    const b = buildGrid(solutionLayout).grid;
    const wrong = [];
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const x = a[r][c];
      const y = b[r][c];
      const same = (!x && !y) || (x && y && x.t === y.t && x.color === y.color);
      if (!same) wrong.push([r, c]);
    }
    return { correct: wrong.length === 0, wrongCells: wrong };
  }

  // ------------------------------------------------------------- Aléatoire
  /** Générateur pseudo-aléatoire reproductible. */
  function rng(seed) {
    let a = seed >>> 0 || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const PLACEMENTS = GEMS.map((_, g) => allPlacements(g));

  /** Disposition aléatoire valide. */
  function randomLayout(random) {
    random = random || Math.random;
    for (let attempt = 0; attempt < 5000; attempt++) {
      const layout = Array(GEMS.length).fill(null);
      const order = [0, 4, 3, 2, 1]; // les grandes pièces d'abord
      let failed = false;
      for (const g of order) {
        let placed = false;
        for (let t = 0; t < 60; t++) {
          const list = PLACEMENTS[g];
          layout[g] = list[Math.floor(random() * list.length)];
          const v = validate(layout);
          if (v.errors.length === 0) {
            placed = true;
            break;
          }
        }
        if (!placed) {
          failed = true;
          break;
        }
      }
      if (!failed && validate(layout).ok) return layout;
    }
    throw new Error("Impossible de générer une disposition");
  }

  return {
    W, H, ROWS, BOTTOM, LABELS, DIRS, OPPOSITE, SIDES, COLORS, GEMS, GEM_COLOR_NAMES, PLACEMENTS,
    reflect, rotateShape, allPlacements, entryOf, exitLabel, cellName, parseCell,
    buildGrid, validate, hiddenGems, trace, queryCell, answerText, cellAnswerText,
    signature, compare, mixKey, rng, randomLayout,
  };
});
