/*
 * Ilakaka Mine — dessin du plateau en SVG.
 *
 * const board = IlakakaBoard.create(element, { onLabel, onCell, onHover });
 * board.render({ gems, ghost, marks, cellAnswers, badges, armed, highlight,
 *                beams, wrongCells, selectedGem, labelsActive });
 */
(function (root) {
  "use strict";
  const E = root.IlakakaEngine;
  const U = 40; // taille d'une case en unités SVG
  const M = 1.85; // marge (en cases) autour de la grille
  const VW = (E.W + 2 * M) * U;
  const VH = (E.H + 2 * M) * U;

  const GEM_STYLE = {
    W: { a: "#ffffff", b: "#d8d4ca", line: "#b3ad9f", glow: "#ffffff" },
    R: { a: "#ff5a5f", b: "#c8141d", line: "#8e0c13", glow: "#ff3b44" },
    J: { a: "#ffd866", b: "#eb9a0e", line: "#b97503", glow: "#ffc23a" },
    B: { a: "#5c9bf0", b: "#1f56aa", line: "#a9c8ff", glow: "#3d7fe0" },
  };

  const POLY = {
    P: [[0, 0], [1, 0], [1, 1], [0, 1]],
    NO: [[0, 0], [1, 0], [0, 1]],
    NE: [[0, 0], [1, 0], [1, 1]],
    SE: [[1, 0], [1, 1], [0, 1]],
    SO: [[0, 0], [1, 1], [0, 1]],
  };

  const px = (v) => (v * U).toFixed(1);

  function polygon(type, r, c) {
    return POLY[type].map(([x, y]) => `${px(c + x)},${px(r + y)}`).join(" ");
  }

  function defs(prefix) {
    let s = "<defs>";
    for (const [k, st] of Object.entries(GEM_STYLE)) {
      s += `<linearGradient id="${prefix}g${k}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${st.a}"/><stop offset="1" stop-color="${st.b}"/></linearGradient>`;
    }
    s += `<filter id="${prefix}shadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#000" flood-opacity=".45"/></filter>
      <filter id="${prefix}glow" filterUnits="userSpaceOnUse" x="${-M * U}" y="${-M * U}" width="${VW}" height="${VH}">
        <feGaussianBlur stdDeviation="2.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <pattern id="${prefix}stone" width="80" height="80" patternUnits="userSpaceOnUse">
        <rect width="80" height="80" fill="#0b1650"/>
        <path d="M0 80L80 0M-20 20L20 -20M60 100L100 60" stroke="#0e1b5c" stroke-width="6"/>
        <circle cx="12" cy="18" r="1.2" fill="#2a4bd6" opacity=".6"/><circle cx="55" cy="40" r="1.4" fill="#18d8ff" opacity=".25"/>
      </pattern></defs>`;
    return s;
  }

  /** Dessine une gemme (liste de polygones). */
  function gemSVG(prefix, g, placement, opts) {
    opts = opts || {};
    const gem = E.GEMS[g];
    const [oi, r0, c0] = placement;
    const o = gem.orientations[oi];
    const st = GEM_STYLE[gem.color];
    const cls = ["gem", opts.ghost ? "ghost" : "", opts.invalid ? "invalid" : "", opts.selected ? "selected" : ""]
      .filter(Boolean)
      .join(" ");
    let s = `<g class="${cls}" data-gem="${g}" ${opts.ghost ? "" : `filter="url(#${prefix}shadow)"`}>`;
    for (const [dr, dc, t] of o.cells) {
      s += `<polygon points="${polygon(t, r0 + dr, c0 + dc)}" fill="url(#${prefix}g${gem.color})" stroke="${st.line}" stroke-width="1.3" stroke-linejoin="round"/>`;
    }
    s += "</g>";
    return s;
  }

  /** Petite icône SVG autonome d'une gemme. */
  function gemIcon(g, oi, size) {
    const list = E.GEMS[g].orientations;
    oi = (oi || 0) % list.length;
    const o = list[oi];
    const pad = 0.15;
    const vb = `${-pad * U} ${-pad * U} ${(o.w + 2 * pad) * U} ${(o.h + 2 * pad) * U}`;
    const id = "i" + g + "_" + oi + "_";
    return `<svg class="gem-icon" viewBox="${vb}" width="${size || 48}" height="${size || 48}" aria-hidden="true">${defs(id)}${gemSVG(id, g, [oi, 0, 0])}</svg>`;
  }

  /** Coordonnées (en cases) du centre d'une étiquette du bord. */
  function labelPos(label, offset, lateral) {
    const e = E.entryOf(label);
    const d = 0.72 + (offset || 0);
    const l = lateral || 0;
    if (e.side === "N") return [e.c + 0.5 + l, -d];
    if (e.side === "S") return [e.c + 0.5 + l, E.H + d];
    if (e.side === "E") return [E.W + d, e.r + 0.5 + l];
    return [-d, e.r + 0.5 + l];
  }

  function create(el, handlers) {
    handlers = handlers || {};
    const prefix = "b" + Math.random().toString(36).slice(2, 7);
    el.classList.add("board");
    el.innerHTML = `<svg viewBox="${-M * U} ${-M * U} ${VW} ${VH}" role="img" aria-label="Plateau de la mine"></svg>`;
    const svg = el.firstChild;

    svg.addEventListener("click", (ev) => {
      const t = ev.target.closest("[data-label],[data-cell]");
      if (!t) return;
      if (t.dataset.label && handlers.onLabel) handlers.onLabel(t.dataset.label);
      else if (t.dataset.cell && handlers.onCell) {
        const [r, c] = t.dataset.cell.split(",").map(Number);
        handlers.onCell(r, c);
      }
    });
    let lastHover = null;
    svg.addEventListener("pointermove", (ev) => {
      if (ev.pointerType === "touch") return;
      const t = ev.target.closest("[data-cell]");
      const key = t ? t.dataset.cell : null;
      if (key === lastHover) return;
      lastHover = key;
      if (handlers.onHover) handlers.onHover(key ? key.split(",").map(Number) : null);
    });
    svg.addEventListener("pointerleave", () => {
      lastHover = null;
      if (handlers.onHover) handlers.onHover(null);
    });

    function render(st) {
      st = st || {};
      let s = defs(prefix);
      // Cadre
      s += `<rect x="${px(-M + 0.08)}" y="${px(-M + 0.08)}" width="${px(E.W + 2 * M - 0.16)}" height="${px(E.H + 2 * M - 0.16)}" rx="8" class="frame"/>`;
      s += `<rect x="${px(-M + 0.3)}" y="${px(-M + 0.3)}" width="${px(E.W + 2 * M - 0.6)}" height="${px(E.H + 2 * M - 0.6)}" rx="4" class="stitch"/>`;
      s += `<rect x="0" y="0" width="${px(E.W)}" height="${px(E.H)}" fill="url(#${prefix}stone)" class="ground"/>`;
      // Cases impossibles à la fin (cases erronées)
      if (st.wrongCells)
        for (const [r, c] of st.wrongCells)
          s += `<rect x="${px(c)}" y="${px(r)}" width="${U}" height="${U}" class="wrong-cell"/>`;
      // Lignes de la grille
      let lines = "";
      for (let c = 0; c <= E.W; c++) lines += `M${px(c)} 0V${px(E.H)}`;
      for (let r = 0; r <= E.H; r++) lines += `M0 ${px(r)}H${px(E.W)}`;
      s += `<path d="${lines}" class="grid-lines"/>`;

      // Marques du prospecteur
      if (st.marks)
        for (const [key, m] of Object.entries(st.marks)) {
          const [r, c] = key.split(",").map(Number);
          s += `<text x="${px(c + 0.5)}" y="${px(r + 0.5)}" class="mark mark-${m}">${m === "x" ? "✕" : "◯"}</text>`;
        }
      // Gemmes
      if (st.gems)
        st.gems.forEach((p, g) => {
          if (p && !(st.ghost && st.ghost.g === g && st.ghost.hideOriginal))
            s += gemSVG(prefix, g, p, { selected: st.selectedGem === g });
        });
      if (st.ghost && st.ghost.p) s += gemSVG(prefix, st.ghost.g, st.ghost.p, { ghost: true, invalid: st.ghost.invalid });

      // Réponses aux questions de case
      if (st.cellAnswers)
        for (const [key, col] of Object.entries(st.cellAnswers)) {
          const [r, c] = key.split(",").map(Number);
          const fill = col ? GEM_STYLE[col].a : "none";
          s += `<g class="cell-answer"><circle cx="${px(c + 0.8)}" cy="${px(r + 0.2)}" r="6" fill="${fill}" class="${col ? "" : "none"}"/>${
            col ? "" : `<path d="M${px(c + 0.8) - 4} ${px(r + 0.2) - 4}l8 8" class="none-slash"/>`
          }</g>`;
        }

      // Rayons (révélation)
      if (st.beams)
        for (const b of st.beams) {
          const pts = b.path.map(([x, y]) => `${px(x)},${px(y)}`).join(" ");
          const incolore = b.hex === "transparent";
          s += `<polyline points="${pts}" class="beam-shadow"/>`;
          s += `<polyline points="${pts}" class="beam ${incolore ? "incolore" : ""}" stroke="${incolore ? "#ffffff" : b.hex}" filter="url(#${prefix}glow)"/>`;
        }

      // Case armée (question de case)
      if (st.armed && st.armed.type === "cell")
        s += `<rect x="${px(st.armed.c)}" y="${px(st.armed.r)}" width="${U}" height="${U}" class="armed-cell"/>`;

      // Zones cliquables des cases
      s += `<g class="hit">`;
      for (let r = 0; r < E.H; r++)
        for (let c = 0; c < E.W; c++)
          s += `<rect x="${px(c)}" y="${px(r)}" width="${U}" height="${U}" data-cell="${r},${c}"><title>${E.cellName(r, c)}</title></rect>`;
      s += `</g>`;

      // Étiquettes du bord + pastilles des réponses
      const hl = st.highlight || new Set();
      for (const label of E.LABELS) {
        const [x, y] = labelPos(label);
        const armed = st.armed && st.armed.type === "beam" && st.armed.label === label;
        const cls = ["edge-label", st.labelsActive ? "active" : "", armed ? "armed" : "", hl.has(label) ? "hl" : ""]
          .filter(Boolean)
          .join(" ");
        s += `<g class="${cls}" data-label="${label}" role="button" aria-label="Rayon ${label}">
          <rect x="${px(x - 0.4)}" y="${px(y - 0.4)}" width="${U * 0.8}" height="${U * 0.8}" rx="4"/>
          <text x="${px(x)}" y="${px(y)}">${label}</text></g>`;
        const list = (st.badges && st.badges[label]) || [];
        const shown = list.length > 4 ? list.slice(-3) : list;
        shown.forEach((b, i) => {
          const row = Math.floor(i / 2);
          const lateral = shown.length === 1 ? 0 : i % 2 ? 0.22 : -0.22;
          const [bx, by] = labelPos(label, 0.53 + row * 0.41, lateral);
          const light = ["W", "J", "JW", "BW", "RW", "JRW", "BJW", "BRW"].includes(b.key);
          const incolore = b.hex === "transparent";
          s += `<g class="badge${b.hl ? " hl" : ""}">
            <circle cx="${px(bx)}" cy="${px(by)}" r="${U * 0.19}" fill="${incolore ? "#0b1650" : b.hex}" class="${incolore ? "incolore" : ""}"/>
            <text x="${px(bx)}" y="${px(by)}" fill="${light ? "#1b2033" : "#fff"}">${b.n}</text></g>`;
        });
        if (list.length > 4) {
          const [bx, by] = labelPos(label, 0.94, 0.22);
          s += `<g class="badge more"><text x="${px(bx)}" y="${px(by)}">+${list.length - 3}</text></g>`;
        }
      }
      svg.innerHTML = s;
    }

    return { render, el };
  }

  root.IlakakaBoard = { create, gemIcon, GEM_STYLE };
})(typeof self !== "undefined" ? self : this);
