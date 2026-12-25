/*
 * Ilakaka Mine — estimation de la difficulté d'une mine.
 *
 * Idée : la difficulté = le nombre minimum de questions nécessaires pour que la
 * disposition cachée soit la SEULE compatible avec les réponses.
 *
 * Il existe ~10^11 dispositions possibles, impossible de toutes les tester. On
 * construit donc un échantillon d'alternatives « dangereuses » (celles qui
 * ressemblent à la vraie : une, deux ou trois gemmes déplacées ou tournées, les
 * deux grands triangles échangés, plus des dispositions aléatoires), puis on cherche
 * le plus petit ensemble de rayons qui les élimine toutes (problème de couverture
 * d'ensemble : glouton + recherche exacte bornée). Les alternatives qu'aucun rayon
 * ne distingue nécessitent des questions « Qu'y a-t-il en … ? ».
 *
 * Le résultat est une estimation (borne basse sur l'échantillon), mais elle est
 * très stable et suffit à classer les mines.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.IlakakaSolver = factory(root.IlakakaEngine);
})(typeof self !== "undefined" ? self : this, function (E) {
  "use strict";

  const LEVELS = [
    { id: "facile", name: "Facile", max: 3 },
    { id: "moyen", name: "Moyen", max: 4 },
    { id: "difficile", name: "Difficile", max: 5 },
    { id: "expert", name: "Expert", max: Infinity },
  ];

  function levelFor(total) {
    return LEVELS.find((l) => total <= l.max);
  }

  function beamAnswers(grid) {
    return E.LABELS.map((label) => {
      const t = E.trace(grid, label);
      return t.to + "|" + t.key;
    });
  }

  function estimateDifficulty(layout, opts) {
    opts = Object.assign(
      {
        seed: 12345,
        nearPairs: 5000,
        nearTriples: 3000,
        farPairs: 3000,
        randoms: 600,
        refineTries: 25000,
        refineRounds: 8,
        exactBudget: 250000,
      },
      opts || {}
    );
    const t0 = Date.now();
    const random = E.rng(opts.seed);
    const target = E.validate(layout);
    if (!target.ok) throw new Error("Disposition invalide : " + target.errors.map((e) => e.message).join(" "));
    const tSig = E.signature(target.grid);
    const tAns = beamAnswers(target.grid);
    const Q = tAns.length;

    // ---- 1. Échantillon d'alternatives
    const seen = new Set([tSig]);
    const cands = []; // { grid, elim: Uint8Array(Q) }
    function add(L) {
      const v = E.validate(L);
      if (!v.ok) return false;
      const sig = E.signature(v.grid);
      if (seen.has(sig)) return false;
      seen.add(sig);
      const elim = new Uint8Array(Q);
      for (let q = 0; q < Q; q++) {
        const t = E.trace(v.grid, E.LABELS[q]);
        elim[q] = t.to + "|" + t.key !== tAns[q] ? 1 : 0;
      }
      cands.push({ grid: v.grid, elim });
      return true;
    }

    const dist = (a, b) => Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    const near = layout.map(() => []); // déplacements <= 2 cases (toutes orientations)
    const near1 = layout.map(() => []); // déplacements <= 1 case
    layout.forEach((p, g) => {
      for (const alt of E.PLACEMENTS[g]) {
        const L = layout.slice();
        L[g] = alt;
        add(L);
        if (dist(alt, p) <= 2) near[g].push(alt);
        if (dist(alt, p) <= 1) near1[g].push(alt);
      }
    });
    // Les deux grands triangles ont la même forme : on les échange.
    {
      const L = layout.slice();
      L[0] = layout[4];
      L[4] = layout[0];
      add(L);
    }
    // Toutes les paires de petits déplacements.
    for (let g = 0; g < 5; g++) for (let h = g + 1; h < 5; h++)
      for (const a of near1[g]) for (const b of near1[h]) {
        const L = layout.slice();
        L[g] = a;
        L[h] = b;
        add(L);
      }
    const pick = (arr) => arr[Math.floor(random() * arr.length)];
    const twoGems = () => {
      const g = Math.floor(random() * 5);
      let h = Math.floor(random() * 4);
      if (h >= g) h++;
      return [g, h];
    };
    for (let i = 0; i < opts.nearPairs; i++) {
      const [g, h] = twoGems();
      const L = layout.slice();
      L[g] = pick(near[g]);
      L[h] = pick(near[h]);
      add(L);
    }
    for (let i = 0; i < opts.farPairs; i++) {
      const [g, h] = twoGems();
      const L = layout.slice();
      L[g] = pick(E.PLACEMENTS[g]);
      L[h] = pick(random() < 0.5 ? near[h] : E.PLACEMENTS[h]);
      add(L);
    }
    for (let i = 0; i < opts.nearTriples; i++) {
      const gs = [0, 1, 2, 3, 4].sort(() => random() - 0.5).slice(0, 3);
      const L = layout.slice();
      for (const g of gs) L[g] = pick(near[g]);
      add(L);
    }
    for (let i = 0; i < opts.randoms; i++) add(E.randomLayout(random));

    // ---- 2. Couverture minimale par des rayons (glouton puis recherche exacte bornée)
    function solve() {
      const reachable = cands.filter((c) => c.elim.some(Boolean));
      let best = greedyCover(reachable, Q);
      let exact = true;
      if (reachable.length && best.length > 1) {
        const res = exactCover(reachable, Q, best.length - 1, opts.exactBudget);
        if (res.cover) best = res.cover;
        exact = !res.exhausted;
      }
      return { best, exact };
    }

    // ---- 3. Raffinement : on cherche activement des dispositions qui donnent les
    // mêmes réponses que la vraie sur les rayons choisis ; s'il y en a, on les ajoute
    // et on recommence.
    function mutate() {
      const n = 1 + Math.floor(random() * random() * 5);
      const gs = [0, 1, 2, 3, 4].sort(() => random() - 0.5).slice(0, n);
      const L = layout.slice();
      for (const g of gs) L[g] = pick(random() < 0.6 ? near[g] : E.PLACEMENTS[g]);
      return L;
    }
    function refine(cover) {
      let added = 0;
      for (let i = 0; i < opts.refineTries && added < 40; i++) {
        const L = mutate();
        const bg = E.buildGrid(L);
        if (bg.errors.length) continue;
        let same = true;
        for (const q of cover) {
          const t = E.trace(bg.grid, E.LABELS[q]);
          if (t.to + "|" + t.key !== tAns[q]) {
            same = false;
            break;
          }
        }
        if (same && add(L)) added++;
      }
      return added;
    }

    let { best, exact } = solve();
    for (let round = 0; round < opts.refineRounds; round++) {
      if (!refine(best)) break;
      ({ best, exact } = solve());
    }
    const residual = cands.filter((c) => !c.elim.some(Boolean));

    // ---- 4. Questions de case pour les alternatives invisibles aux rayons
    const cellQuestions = [];
    if (residual.length) {
      let remaining = residual;
      while (remaining.length) {
        let bestCell = null;
        let bestCount = 0;
        for (let r = 0; r < E.H; r++) for (let c = 0; c < E.W; c++) {
          const tv = E.queryCell(target.grid, r, c);
          let n = 0;
          for (const cand of remaining) if (E.queryCell(cand.grid, r, c) !== tv) n++;
          if (n > bestCount) {
            bestCount = n;
            bestCell = [r, c];
          }
        }
        if (!bestCell) break;
        cellQuestions.push(E.cellName(bestCell[0], bestCell[1]));
        const tv = E.queryCell(target.grid, bestCell[0], bestCell[1]);
        remaining = remaining.filter((cand) => E.queryCell(cand.grid, bestCell[0], bestCell[1]) === tv);
      }
    }

    const total = best.length + cellQuestions.length;
    const level = levelFor(total);
    return {
      beams: best.length,
      cells: cellQuestions.length,
      total,
      level: level.id,
      levelName: level.name,
      sequence: best.map((q) => E.LABELS[q]),
      cellSequence: cellQuestions,
      candidates: cands.length,
      exact,
      ms: Date.now() - t0,
    };
  }

  function greedyCover(cands, Q) {
    let remaining = cands;
    const chosen = [];
    while (remaining.length) {
      let bq = -1;
      let bn = 0;
      for (let q = 0; q < Q; q++) {
        let n = 0;
        for (const c of remaining) n += c.elim[q];
        if (n > bn) {
          bn = n;
          bq = q;
        }
      }
      if (bq < 0) break;
      chosen.push(bq);
      remaining = remaining.filter((c) => !c.elim[bq]);
    }
    return chosen;
  }

  /** Cherche une couverture de taille <= k (recherche en profondeur, budget de nœuds). */
  function exactCover(cands, Q, k, budget) {
    const n = cands.length;
    const words = (n + 31) >>> 5;
    const beamBits = [];
    for (let q = 0; q < Q; q++) {
      const b = new Uint32Array(words);
      cands.forEach((c, i) => c.elim[q] && (b[i >>> 5] |= 1 << (i & 31)));
      beamBits.push(b);
    }
    // Les candidats les plus « durs » (peu de rayons les éliminent) d'abord.
    const order = cands
      .map((c, i) => ({ i, beams: [...c.elim].map((v, q) => (v ? q : -1)).filter((q) => q >= 0) }))
      .sort((a, b) => a.beams.length - b.beams.length);

    let nodes = 0;
    let exhausted = false;
    let found = null;

    function firstUncovered(U) {
      for (const o of order) if (U[o.i >>> 5] & (1 << (o.i & 31))) return o;
      return null;
    }
    function dfs(U, depth, chosen) {
      if (++nodes > budget) {
        exhausted = true;
        return false;
      }
      const o = firstUncovered(U);
      if (!o) {
        found = chosen.slice();
        return true;
      }
      if (depth === 0) return false;
      for (const q of o.beams) {
        const b = beamBits[q];
        const U2 = new Uint32Array(words);
        for (let w = 0; w < words; w++) U2[w] = U[w] & ~b[w];
        chosen.push(q);
        if (dfs(U2, depth - 1, chosen)) return true;
        chosen.pop();
        if (exhausted) return false;
      }
      return false;
    }

    let best = null;
    for (let size = k; size >= 1; size--) {
      const U = new Uint32Array(words);
      for (let i = 0; i < n; i++) U[i >>> 5] |= 1 << (i & 31);
      found = null;
      dfs(U, size, []);
      if (found) best = found;
      else break;
      if (exhausted) break;
    }
    return { cover: best, exhausted };
  }

  return { estimateDifficulty, levelFor, LEVELS };
});
