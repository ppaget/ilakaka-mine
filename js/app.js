/*
 * Ilakaka Mine — application (écrans, modes de jeu, tableau de bord).
 */
(function () {
  "use strict";
  const E = window.IlakakaEngine;
  const S = window.IlakakaSolver;
  const ST = window.IlakakaStorage;
  const B = window.IlakakaBoard;
  const LEVELS = window.ILAKAKA_LEVELS || [];

  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const levelInfo = (id) => S.LEVELS.find((l) => l.id === id) || { id, name: id };
  const key = (r, c) => r + "," + c;

  // =============================================================== Routeur
  // Chaque écran principal a son adresse (#solo, #stats…) dans l'historique du navigateur :
  // le bouton « retour » reste dans le site et un rechargement garde l'écran.
  // Les écrans de partie (placement, passage d'appareil, partie, salle d'attente) partagent UNE
  // seule entrée « #partie » : revenir en arrière quitte la partie (sauvegardée) sans jamais
  // réafficher une étape précédente, par exemple la mine du joueur d'avant en duo local.
  const PLAY_VIEWS = new Set(["game", "place", "handoff", "lobby"]);
  const HASH_OF = { levels: "solo", "duo-setup": "duo", online: "en-ligne", dashboard: "stats", rules: "regles" };
  const VIEW_OF = Object.fromEntries(Object.entries(HASH_OF).map(([v, h]) => [h, v]));
  let currentView = "home";
  let lastPlayView = null;
  function go(view, opts) {
    opts = opts || {};
    const prev = currentView;
    currentView = view;
    if (PLAY_VIEWS.has(view)) lastPlayView = view;
    $$(".view").forEach((v) => (v.hidden = v.id !== "view-" + view));
    $$(".topbar nav button").forEach((b) => b.classList.toggle("on", b.dataset.go === view));
    const render = { home: renderHome, levels: renderLevels, dashboard: renderDashboard, rules: renderRules, "duo-setup": renderDuoSetup, online: renderOnline }[view];
    if (render) render();
    if (!opts.fromHistory) {
      const hash = PLAY_VIEWS.has(view) ? "#partie" : HASH_OF[view] ? "#" + HASH_OF[view] : "";
      const url = location.pathname + location.search + hash;
      const same = view === prev || (PLAY_VIEWS.has(view) && PLAY_VIEWS.has(prev));
      if (opts.replace || same) history.replaceState({ view }, "", url);
      else history.pushState({ view }, "", url);
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener("popstate", (ev) => {
    const d = $("#dialog");
    if (d.open) d.close();
    const view = (ev.state && ev.state.view) || VIEW_OF[location.hash.slice(1)] || "home";
    if (PLAY_VIEWS.has(view)) {
      // « Suivant » vers une partie quittée : on la réaffiche telle qu'elle était.
      if (!G || !lastPlayView) return go("home", { replace: true });
      go(lastPlayView, { fromHistory: true });
      if (lastPlayView === "game") renderGame();
      else if (lastPlayView === "place") renderPlace();
      return;
    }
    go(view, { fromHistory: true });
  });
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-go]");
    if (b) go(b.dataset.go);
  });

  // =============================================================== Utilitaires UI
  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2600);
  }

  function dialog(html, buttons) {
    const d = $("#dialog");
    $("#dialog-content").innerHTML =
      html + `<div class="dialog-buttons">${(buttons || [{ label: "OK", cls: "primary" }])
        .map((b, i) => `<button class="btn ${b.cls || ""}" data-i="${i}">${b.label}</button>`)
        .join("")}</div>`;
    $$(".dialog-buttons button", d).forEach((btn) =>
      btn.addEventListener("click", () => {
        d.close();
        const b = (buttons || [])[Number(btn.dataset.i)];
        if (b && b.action) b.action();
      })
    );
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
  }

  function chip(colorKey) {
    const c = E.COLORS[colorKey];
    return `<span class="chip ${colorKey === "" ? "incolore" : ""}" style="background:${c.hex}" title="${c.name}"></span>`;
  }

  function stars(n, max) {
    max = max || 3;
    return `<span class="stars" aria-label="${n} étoile(s) sur ${max}">${"★".repeat(n)}<span class="off">${"★".repeat(max - n)}</span></span>`;
  }

  function starsFor(questions, optimum) {
    if (optimum == null) return 1;
    if (questions <= optimum) return 3;
    if (questions <= optimum + 2) return 2;
    return 1;
  }

  // =============================================================== État
  let G = null; // partie en cours (sérialisable)
  const ui = {
    mode: "gem", // gem | mark | cell
    selectedGem: null,
    pendingO: [0, 0, 0, 0, 0],
    armed: null,
    hover: null,
    highlight: null,
    reveal: "mine", // mine | guess  (après la partie)
    revealBeams: new Set(),
    allBeams: false,
    netView: "sheet", // sheet | mine  (duo en ligne)
  };
  function resetUI() {
    ui.mode = "gem";
    ui.selectedGem = null;
    ui.pendingO = [0, 0, 0, 0, 0];
    ui.armed = null;
    ui.hover = null;
    ui.highlight = null;
    ui.reveal = "mine";
    ui.revealBeams = new Set();
    ui.allBeams = false;
    ui.netView = "sheet";
  }

  const newSheet = () => ({ guess: [null, null, null, null, null], marks: {}, cellAnswers: {}, history: [], proposals: 0 });

  function persist() {
    if (G && G.kind === "net") {
      if (NETC) NETC.saveSecret(G.code, { sheet: { guess: G.sheet.guess, marks: G.sheet.marks }, draft: G.place.layout });
      return;
    }
    if (G && !G.over) ST.saveCurrent(G);
  }

  // Contexte du prospecteur actuel.
  function ctx() {
    if (!G) return null;
    if (G.kind === "net") {
      const d = G.d;
      if (!d) return null;
      return {
        sheet: G.sheet,
        hidden: d.oppReveal ? d.oppReveal.layout : null,
        canAsk: d.status === "play" && d.myTurn && !d.pending && !G.sending,
        name: d.myName,
        opponent: d.oppName,
        p: G.p,
        over: d.over,
        net: d,
      };
    }
    if (G.kind === "solo") {
      return { sheet: G.sheet, hidden: G.level.layout, canAsk: !G.over, name: G.player, over: G.over };
    }
    const p = G.over ? G.viewer : G.turn;
    return {
      sheet: G.players[p].sheet,
      hidden: G.players[1 - p].layout,
      canAsk: !G.over && G.phase === "play" && !G.turnUsed,
      name: G.players[p].name,
      opponent: G.players[1 - p].name,
      p,
      over: G.over,
    };
  }
  let gridCache = { layout: null, grid: null };
  function hiddenGrid(layout) {
    if (gridCache.layout !== layout) gridCache = { layout, grid: E.buildGrid(layout).grid };
    return gridCache.grid;
  }

  // =============================================================== Placement des gemmes (feuille ou mine)
  function gemAt(layout, r, c) {
    for (let g = 0; g < layout.length; g++) {
      const p = layout[g];
      if (!p) continue;
      const o = E.GEMS[g].orientations[p[0]];
      for (const [dr, dc] of o.cells) if (p[1] + dr === r && p[2] + dc === c) return g;
    }
    return null;
  }
  function orientationOf(layout, g) {
    return layout[g] ? layout[g][0] : ui.pendingO[g];
  }
  function anchored(g, oi, r, c) {
    const o = E.GEMS[g].orientations[oi];
    const r0 = Math.max(0, Math.min(E.H - o.h, r - Math.floor((o.h - 1) / 2)));
    const c0 = Math.max(0, Math.min(E.W - o.w, c - Math.floor((o.w - 1) / 2)));
    return [oi, r0, c0];
  }
  /** Touche sur une case en mode gemme. Retourne true si la disposition a changé. */
  function gemTap(layout, r, c) {
    const there = gemAt(layout, r, c);
    if (there != null && there !== ui.selectedGem) {
      ui.selectedGem = there;
      return false;
    }
    if (ui.selectedGem == null) {
      toast("Choisis d'abord une gemme dans la barre ci-dessous.");
      return false;
    }
    const g = ui.selectedGem;
    layout[g] = anchored(g, orientationOf(layout, g), r, c);
    return true;
  }
  function rotateSelected(layout) {
    const g = ui.selectedGem;
    if (g == null) return false;
    const n = E.GEMS[g].orientations.length;
    const o = (orientationOf(layout, g) + 1) % n;
    ui.pendingO[g] = o;
    if (layout[g]) {
      const old = E.GEMS[g].orientations[layout[g][0]];
      const cr = layout[g][1] + Math.floor((old.h - 1) / 2);
      const cc = layout[g][2] + Math.floor((old.w - 1) / 2);
      layout[g] = anchored(g, o, cr, cc);
    }
    return true;
  }
  function removeSelected(layout) {
    if (ui.selectedGem == null || !layout[ui.selectedGem]) return false;
    layout[ui.selectedGem] = null;
    return true;
  }
  function ghostFor(layout) {
    if (ui.mode !== "gem" || ui.selectedGem == null || !ui.hover) return null;
    const g = ui.selectedGem;
    const [r, c] = ui.hover;
    const there = gemAt(layout, r, c);
    if (there != null && there !== g) return null;
    const p = anchored(g, orientationOf(layout, g), r, c);
    const test = layout.slice();
    test[g] = p;
    const v = E.validate(test);
    const invalid = v.errors.some((e) => e.gems.includes(g));
    return { g, p, invalid, hideOriginal: true };
  }

  function toolbarHTML(layout, withModes) {
    let s = "";
    if (withModes) {
      const m = (id, icon, label) =>
        `<button class="tool ${ui.mode === id ? "on" : ""}" data-mode="${id}" title="${label}"><span>${icon}</span><small>${label}</small></button>`;
      s += `<div class="tool-group modes-group">${m("gem", "💎", "Gemmes")}${m("mark", "✕", "Marquer")}${m("cell", "?", "Case")}</div>`;
    }
    s += `<div class="tool-group palette ${withModes && ui.mode !== "gem" ? "dim" : ""}">`;
    E.GEMS.forEach((gem, g) => {
      const placed = !!layout[g];
      s += `<button class="gem-btn ${ui.selectedGem === g ? "on" : ""} ${placed ? "placed" : ""}" data-gem="${g}" title="${gem.name} (${g + 1})">
        ${B.gemIcon(g, orientationOf(layout, g), 40)}${placed ? '<i class="tick">✓</i>' : ""}</button>`;
    });
    s += `</div><div class="tool-group">
      <button class="tool" data-act="rotate" title="Tourner (R)" ${ui.selectedGem == null ? "disabled" : ""}><span>⟳</span><small>Tourner</small></button>
      <button class="tool" data-act="remove" title="Retirer (Suppr)" ${ui.selectedGem == null || !layout[ui.selectedGem] ? "disabled" : ""}><span>🗑</span><small>Retirer</small></button>
    </div>`;
    return s;
  }

  function bindToolbar(el, layout, onChange) {
    el.onclick = (ev) => {
      const t = ev.target.closest("button");
      if (!t || t.disabled) return;
      if (t.dataset.mode) {
        ui.mode = t.dataset.mode;
        ui.armed = null;
      } else if (t.dataset.gem != null) {
        const g = Number(t.dataset.gem);
        ui.selectedGem = ui.selectedGem === g ? null : g;
        ui.mode = "gem";
      } else if (t.dataset.act === "rotate") {
        if (rotateSelected(layout())) return onChange(true);
      } else if (t.dataset.act === "remove") {
        if (removeSelected(layout())) return onChange(true);
      }
      onChange(false);
    };
  }

  // =============================================================== Écran de partie
  const gameBoard = B.create($("#game-board"), {
    onLabel: onLabel,
    onCell: onGameCell,
    onHover: (h) => {
      ui.hover = h;
      renderGameBoard();
    },
  });

  function onLabel(label) {
    const c = ctx();
    if (!c) return;
    if (c.over) {
      // Après la partie : afficher le trajet du rayon.
      const id = "L" + label;
      ui.revealBeams.has(id) ? ui.revealBeams.delete(id) : ui.revealBeams.add(id);
      return renderGame();
    }
    if (G.kind === "net" && ui.netView === "mine") return;
    if (!c.canAsk) return toast(cannotAskMessage());
    if (ui.armed && ui.armed.type === "beam" && ui.armed.label === label) return fireBeam(label);
    ui.armed = { type: "beam", label };
    renderGame();
  }

  function cannotAskMessage() {
    if (G.kind === "net") {
      const d = G.d;
      if (d.status === "final") return "Dernier tour : tu ne peux que proposer une solution.";
      if (d.pending || G.sending) return `En attente de la réponse de ${d.oppName}…`;
      if (!d.myTurn) return `Ce n'est pas ton tour : ${d.oppName} joue.`;
      return "La partie n'a pas encore commencé.";
    }
    return G.kind === "duo" && G.phase === "final" ? "Dernier tour : tu ne peux que proposer une solution." : "Tu as déjà posé ta question ce tour-ci.";
  }

  function onGameCell(r, c) {
    const cx = ctx();
    if (!cx || cx.over) return;
    if (G.kind === "net" && ui.netView === "mine") return;
    if (ui.mode === "gem") {
      if (gemTap(cx.sheet.guess, r, c)) persist();
    } else if (ui.mode === "mark") {
      const k = key(r, c);
      const cur = cx.sheet.marks[k];
      if (!cur) cx.sheet.marks[k] = "x";
      else if (cur === "x") cx.sheet.marks[k] = "o";
      else delete cx.sheet.marks[k];
      persist();
    } else if (ui.mode === "cell") {
      if (!cx.canAsk) return toast(cannotAskMessage());
      if (ui.armed && ui.armed.type === "cell" && ui.armed.r === r && ui.armed.c === c) return askCell(r, c);
      ui.armed = { type: "cell", r, c };
    }
    renderGame();
  }

  function fireBeam(label) {
    if (G.kind === "net") return netAsk("beam", label);
    const cx = ctx();
    const t = E.trace(hiddenGrid(cx.hidden), label);
    cx.sheet.history.push({ n: cx.sheet.history.length + 1, type: "beam", from: label, to: t.to, key: t.key });
    afterQuestion();
  }
  function askCell(r, c) {
    if (G.kind === "net") return netAsk("cell", E.cellName(r, c));
    const cx = ctx();
    const col = E.queryCell(hiddenGrid(cx.hidden), r, c);
    const k = key(r, c);
    cx.sheet.history.push({ n: cx.sheet.history.length + 1, type: "cell", cell: E.cellName(r, c), r, c, color: col });
    cx.sheet.cellAnswers[k] = col;
    if (!col && !cx.sheet.marks[k]) cx.sheet.marks[k] = "x";
    afterQuestion();
  }
  function afterQuestion() {
    ui.armed = null;
    if (G.kind === "duo") G.turnUsed = true;
    persist();
    renderGame();
  }

  function answerHTML(h) {
    if (!h) return "";
    if (h.type === "beam") {
      const c = E.COLORS[h.key];
      const desc = h.key === "" ? "incolore (aucune gemme touchée)" : c.name;
      return `${chip(h.key)} Rayon <b>${h.from}</b> : il ressort <b>${desc}</b> en <b>${h.to}</b>${h.to === h.from ? " (revenu à son point de départ)" : ""}.`;
    }
    return `${h.color ? chip(h.color) : chip("")} En <b>${h.cell}</b> : <b>${E.cellAnswerText(h.color)}</b>.`;
  }

  function badgesFor(history) {
    const badges = {};
    for (const h of history) {
      if (h.type !== "beam") continue;
      const b = { n: h.n, hex: E.COLORS[h.key].hex, key: h.key, hl: ui.highlight === h.n };
      (badges[h.from] = badges[h.from] || []).push(b);
      if (h.to !== h.from) (badges[h.to] = badges[h.to] || []).push(Object.assign({}, b));
    }
    return badges;
  }

  function renderGameBoard() {
    const cx = ctx();
    if (!cx) return;
    const sheet = cx.sheet;
    const netMine = G.kind === "net" && ui.netView === "mine";
    const list = netMine ? cx.net.oppHistory : sheet.history;
    const hl = new Set();
    if (ui.highlight != null) {
      const h = list.find((x) => x.n === ui.highlight);
      if (h && h.type === "beam") {
        hl.add(h.from);
        hl.add(h.to);
      }
    }
    const st = {
      badges: badgesFor(list),
      highlight: hl,
      armed: ui.armed,
      labelsActive: (cx.canAsk || (cx.over && !!cx.hidden)) && !netMine,
    };
    if (netMine) {
      // Ma propre mine, avec les questions de l'adversaire.
      const ca = {};
      list.forEach((h) => h.type === "cell" && (ca[key(h.r, h.c)] = h.color));
      st.gems = NETC.secret(G.code).layout || [];
      st.cellAnswers = ca;
      st.armed = null;
    } else if (cx.over && cx.hidden) {
      const cmp = E.compare(sheet.guess, cx.hidden);
      const grid = hiddenGrid(cx.hidden);
      st.wrongCells = cmp.wrongCells;
      if (ui.reveal === "mine") st.gems = cx.hidden;
      else {
        st.gems = sheet.guess;
        st.marks = sheet.marks;
        st.cellAnswers = sheet.cellAnswers;
      }
      const labels = new Set();
      if (ui.allBeams) sheet.history.forEach((h) => h.type === "beam" && labels.add(h.from));
      sheet.history.forEach((h) => h.type === "beam" && ui.revealBeams.has(h.n) && labels.add(h.from));
      ui.revealBeams.forEach((id) => typeof id === "string" && labels.add(id.slice(1)));
      st.beams = Array.from(labels).map((l) => {
        const t = E.trace(grid, l);
        return { path: t.path, hex: t.color.hex };
      });
    } else {
      st.gems = sheet.guess;
      st.marks = sheet.marks;
      st.cellAnswers = sheet.cellAnswers;
      st.selectedGem = cx.over ? null : ui.selectedGem;
      st.ghost = cx.over ? null : ghostFor(sheet.guess);
    }
    gameBoard.render(st);
  }

  function renderGame() {
    const cx = ctx();
    if (!cx) return go("home");
    const sheet = cx.sheet;
    // En-tête
    if (G.kind === "solo") {
      const lv = G.level;
      const info = lv.total != null ? levelInfo(lv.level) : null;
      $("#game-title").textContent = lv.id ? `Mine n°${lv.id}` : "Mine aléatoire";
      $("#game-sub").innerHTML = info
        ? `<span class="pill lvl-${info.id}">${info.name}</span> Le bot y arrive en <b>${lv.total}</b> question${lv.total > 1 ? "s" : ""} · ${esc(G.player)}`
        : `Calcul de la difficulté… · ${esc(G.player)}`;
    } else if (G.kind === "net") {
      const d = cx.net;
      $("#game-title").textContent = d.over ? "Partie terminée" : d.myTurn ? "À toi de jouer" : `Au tour de ${d.oppName}`;
      $("#game-sub").innerHTML = `En ligne · code <b>${G.code}</b> · contre <b>${esc(d.oppName)}</b> ${presence(d)}${
        d.status === "final" ? ' · <span class="pill warn">dernier tour</span>' : ""
      }`;
    } else {
      $("#game-title").textContent = G.over ? `Partie de ${cx.name}` : `Tour de ${cx.name}`;
      $("#game-sub").innerHTML = G.over
        ? `Mine de ${esc(cx.opponent)}`
        : `Tu cherches la mine de <b>${esc(cx.opponent)}</b>${G.phase === "final" ? ' · <span class="pill warn">dernier tour</span>' : ""}`;
    }
    $("#q-count").textContent = sheet.history.length;

    // Réponse
    const last = sheet.history[sheet.history.length - 1];
    const ac = $("#answer-card");
    ac.classList.toggle("fresh", !!last);
    if (G.kind === "net" && ui.netView === "mine")
      ac.innerHTML = `Ta mine, telle que <b>${esc(cx.opponent)}</b> la cherche : ses ${cx.net.oppHistory.length} question(s) sont numérotées sur le bord.`;
    else if (G.kind === "net" && cx.over && !cx.hidden) ac.innerHTML = `En attente de la révélation de la mine de <b>${esc(cx.opponent)}</b>…`;
    else if (cx.over) ac.innerHTML = "Partie terminée. Touche le bord ou une question pour afficher le trajet des rayons dans la vraie mine.";
    else if (G.kind === "net" && (cx.net.myPending || G.sending))
      ac.innerHTML = `⏳ ${netPendingText(cx.net)}<div class="small muted">${cx.net.other.online ? "" : `${esc(cx.opponent)} est hors ligne : la réponse arrivera dès qu'il ou elle rouvrira la partie.`}</div>`;
    else if (G.kind === "duo" && G.turnUsed) ac.innerHTML = answerHTML(last) + `<div class="small muted">Mémorise la réponse, puis passe l'appareil.</div>`;
    else if (last) ac.innerHTML = answerHTML(last);
    else ac.innerHTML = "Touche un numéro ou une lettre du bord pour envoyer un rayon (deux fois pour confirmer).";

    // Barre d'action (confirmation)
    const ab = $("#action-bar");
    if (ui.armed && !cx.over && !(G.kind === "net" && ui.netView === "mine")) {
      ab.hidden = false;
      ab.innerHTML =
        ui.armed.type === "beam"
          ? `<span>Envoyer un rayon depuis <b>${ui.armed.label}</b> ?</span><button class="btn primary" data-a="fire">Envoyer</button><button class="btn ghost" data-a="cancel">Annuler</button>`
          : `<span>Qu'y a-t-il en <b>${E.cellName(ui.armed.r, ui.armed.c)}</b> ?</span><button class="btn primary" data-a="fire">Demander</button><button class="btn ghost" data-a="cancel">Annuler</button>`;
      ab.onclick = (ev) => {
        const a = ev.target.closest("[data-a]");
        if (!a) return;
        if (a.dataset.a === "cancel") {
          ui.armed = null;
          return renderGame();
        }
        if (ui.armed.type === "beam") fireBeam(ui.armed.label);
        else askCell(ui.armed.r, ui.armed.c);
      };
    } else ab.hidden = true;

    // Outils
    const tools = $("#game-tools");
    const netToggle =
      G.kind === "net"
        ? `<div class="tool-group">
        <button class="tool ${ui.netView === "sheet" ? "on" : ""}" data-net="sheet"><span>📝</span><small>Ma feuille</small></button>
        <button class="tool ${ui.netView === "mine" ? "on" : ""}" data-net="mine"><span>⛏️</span><small>Ma mine</small></button></div>`
        : "";
    if (G.kind === "net" && (ui.netView === "mine" || (cx.over && !cx.hidden))) {
      tools.innerHTML = netToggle;
      tools.onclick = netToggleClick;
    } else if (cx.over) {
      tools.innerHTML = netToggle + `<div class="tool-group">
        <button class="tool ${ui.reveal === "mine" ? "on" : ""}" data-reveal="mine"><span>💎</span><small>Vraie mine</small></button>
        <button class="tool ${ui.reveal === "guess" ? "on" : ""}" data-reveal="guess"><span>📝</span><small>Ma feuille</small></button>
        <button class="tool ${ui.allBeams ? "on" : ""}" data-reveal="beams"><span>〰︎</span><small>Mes rayons</small></button></div>`;
      tools.onclick = (ev) => {
        if (netToggleClick(ev)) return;
        const t = ev.target.closest("[data-reveal]");
        if (!t) return;
        if (t.dataset.reveal === "beams") ui.allBeams = !ui.allBeams;
        else ui.reveal = t.dataset.reveal;
        renderGame();
      };
    } else {
      tools.innerHTML = netToggle + toolbarHTML(sheet.guess, true);
      bindToolbar(tools, () => ctx().sheet.guess, (changed) => {
        if (changed) persist();
        renderGame();
      });
      if (G.kind === "net") {
        const inner = tools.onclick;
        tools.onclick = (ev) => (netToggleClick(ev) ? null : inner(ev));
      }
    }

    // Historique
    const netMineView = G.kind === "net" && ui.netView === "mine";
    const histList = netMineView ? cx.net.oppHistory : sheet.history;
    $("#history-title").textContent = netMineView ? `Questions de ${cx.opponent}` : "Questions";
    $("#history-hint").textContent = cx.over && cx.hidden && !netMineView ? "touche pour voir le trajet" : "";
    const hist = $("#history");
    hist.innerHTML = histList.length
      ? histList
          .slice()
          .reverse()
          .map((h) => {
            const body =
              h.type === "beam"
                ? `Rayon <b>${h.from}</b> → <b>${h.to}</b> ${chip(h.key)} <span class="cname">${E.COLORS[h.key].name}</span>`
                : `<b>${h.cell}</b> ? → ${h.color ? chip(h.color) : ""} <span class="cname">${E.cellAnswerText(h.color)}</span>`;
            const on = ui.revealBeams.has(h.n) ? " on" : "";
            return `<li data-n="${h.n}" class="${h.type}${on}"><span class="hn">${h.n}</span>${body}</li>`;
          })
          .join("")
      : `<li class="empty">Aucune question pour l'instant.</li>`;
    hist.onmouseover = (ev) => {
      const li = ev.target.closest("li[data-n]");
      const n = li ? Number(li.dataset.n) : null;
      if (n !== ui.highlight) {
        ui.highlight = n;
        renderGameBoard();
      }
    };
    hist.onmouseleave = () => {
      ui.highlight = null;
      renderGameBoard();
    };
    hist.onclick = (ev) => {
      const li = ev.target.closest("li[data-n]");
      if (!li) return;
      const n = Number(li.dataset.n);
      if (cx.over && cx.hidden && !netMineView) {
        ui.revealBeams.has(n) ? ui.revealBeams.delete(n) : ui.revealBeams.add(n);
        renderGame();
      } else {
        ui.highlight = ui.highlight === n ? null : n;
        renderGameBoard();
      }
    };

    // Actions
    renderGameActions(cx);
    renderGameBoard();
  }

  function renderGameActions(cx) {
    const el = $("#game-actions");
    const placed = cx.sheet.guess.filter(Boolean).length;
    let s = "";
    if (G.kind === "net") return renderNetActions(el, cx, placed);
    if (G.kind === "solo") {
      if (!G.over) {
        s += `<button class="btn primary" data-a="propose" ${placed < 5 ? "disabled" : ""}>Valider ma proposition</button>
          <p class="small muted">${placed < 5 ? `Place les ${5 - placed} gemme(s) restante(s) sur ta feuille.` : "Deux tentatives : la seconde erreur fait perdre."}
          ${cx.sheet.proposals ? `<br><b>Tentative restante : 1</b>` : ""}</p>
          <button class="btn ghost" data-a="giveup">Abandonner</button>`;
      } else {
        const next = G.level.id ? LEVELS.find((l) => l.id === G.level.id + 1) : null;
        s += `<button class="btn primary" data-a="retry">${G.level.id ? "Rejouer cette mine" : "Nouvelle mine aléatoire"}</button>
          ${next ? `<button class="btn" data-a="next">Mine suivante (n°${next.id})</button>` : ""}
          <button class="btn ghost" data-go="levels">Choisir une mine</button>`;
      }
    } else {
      if (G.over) {
        const other = 1 - G.viewer;
        s += `<p>${duoResultText()}</p>
          <button class="btn" data-a="swap">Voir la partie de ${esc(G.players[other].name)}</button>
          <button class="btn primary" data-a="rematch">Revanche</button>
          <button class="btn ghost" data-go="home">Menu</button>`;
      } else if (G.phase === "final") {
        s += `<p class="small"><b>${esc(G.players[G.first].name)}</b> a trouvé ! C'est ton dernier tour : propose ta solution pour arracher l'égalité.</p>
          <button class="btn primary" data-a="propose" ${placed < 5 ? "disabled" : ""}>Proposer ma solution</button>
          <button class="btn ghost" data-a="pass">Je n'ai pas trouvé</button>`;
      } else if (G.turnUsed) {
        s += `<button class="btn primary big" data-a="endturn">Fin du tour → ${esc(G.players[1 - G.turn].name)}</button>`;
      } else {
        s += `<button class="btn primary" data-a="propose" ${placed < 5 ? "disabled" : ""}>Proposer ma solution</button>
          <p class="small muted">Proposer utilise ton tour. Une erreur et tu perds immédiatement.</p>`;
      }
    }
    el.innerHTML = s;
    el.onclick = (ev) => {
      const a = ev.target.closest("[data-a]");
      if (!a || a.disabled) return;
      ({
        propose: propose,
        giveup: () =>
          dialog("<h3>Abandonner ?</h3><p>La mine sera révélée et la partie comptée comme perdue.</p>", [
            { label: "Abandonner", cls: "danger", action: () => finishSolo(false, true) },
            { label: "Continuer", cls: "ghost" },
          ]),
        retry: () => (G.level.id ? startSolo(LEVELS.find((l) => l.id === G.level.id)) : startSolo(null)),
        next: () => startSolo(LEVELS.find((l) => l.id === G.level.id + 1)),
        endturn: endTurn,
        pass: () => endDuo(G.first),
        swap: () => {
          G.viewer = 1 - G.viewer;
          ui.revealBeams = new Set();
          renderGame();
        },
        rematch: () => startDuo(G.players[0].name, G.players[1].name, { computeDifficulty: G.computeDifficulty, randomFirst: true }),
      })[a.dataset.a]();
    };
  }

  // =============================================================== Propositions
  function propose() {
    const cx = ctx();
    const guess = cx.sheet.guess;
    if (guess.some((p) => !p)) return toast("Place les 5 gemmes avant de proposer.");
    const v = E.validate(guess);
    const go = () => {
      if (G.kind === "net") return netPropose(guess);
      const cmp = E.compare(guess, cx.hidden);
      if (G.kind === "solo") soloProposal(cmp.correct);
      else duoProposal(cmp.correct);
    };
    if (!v.ok)
      dialog(
        `<h3>Proposition hors règles</h3><p>Ta feuille enfreint une règle de placement :</p><ul>${[...new Set(v.errors.map((e) => e.message))]
          .map((m) => `<li>${esc(m)}</li>`)
          .join("")}</ul><p>La vraie mine respecte toujours les règles. Valider quand même ?</p>`,
        [
          { label: "Valider quand même", cls: "danger", action: go },
          { label: "Corriger", cls: "ghost" },
        ]
      );
    else go();
  }

  // =============================================================== Solo
  function startSolo(level) {
    stopNet();
    resetUI();
    if (!level) {
      const layout = E.randomLayout();
      G = { kind: "solo", player: ST.currentPlayer, level: { id: null, layout, level: null, total: null }, sheet: newSheet(), startedAt: Date.now(), over: false };
      setTimeout(() => {
        if (!G || G.kind !== "solo" || G.level.layout !== layout) return;
        const d = S.estimateDifficulty(layout);
        Object.assign(G.level, { level: d.level, total: d.total, beams: d.beams, cells: d.cells });
        persist();
        if (currentView === "game") renderGame();
      }, 60);
    } else {
      G = { kind: "solo", player: ST.currentPlayer, level: JSON.parse(JSON.stringify(level)), sheet: newSheet(), startedAt: Date.now(), over: false };
    }
    persist();
    go("game");
    renderGame();
  }

  function soloProposal(correct) {
    if (correct) return finishSolo(true);
    G.sheet.proposals++;
    if (G.sheet.proposals >= 2) return finishSolo(false);
    persist();
    renderGame();
    dialog("<h3>Ce n'est pas ça…</h3><p>Ta proposition est incorrecte. Il te reste <b>une</b> tentative : continue d'interroger la mine.</p>");
  }

  function finishSolo(won, gaveUp) {
    const q = G.sheet.history.length;
    const opt = G.level.total;
    const st = won ? starsFor(q, opt) : 0;
    G.over = true;
    ST.clearCurrent();
    if (G.level.id) ST.recordLevel(G.player, G.level.id, q, st, won);
    ST.addGame({
      mode: "solo",
      player: G.player,
      levelId: G.level.id,
      difficulty: G.level.level,
      optimum: opt,
      questions: q,
      beams: G.sheet.history.filter((h) => h.type === "beam").length,
      cells: G.sheet.history.filter((h) => h.type === "cell").length,
      proposals: G.sheet.proposals + 1,
      result: won ? "win" : "loss",
      durationSec: Math.round((Date.now() - G.startedAt) / 1000),
    });
    ui.reveal = won ? "mine" : "guess";
    ui.selectedGem = null;
    renderGame();
    const optTxt = opt != null ? `Le bot peut la déduire en <b>${opt}</b> question${opt > 1 ? "s" : ""}.` : "";
    if (won)
      dialog(
        `<div class="result win"><div class="big-stars">${stars(st)}</div><h3>Mine trouvée !</h3>
        <p>Tu as posé <b>${q}</b> question${q > 1 ? "s" : ""}. ${optTxt}</p>
        <p class="small muted">★★★ : autant ou moins que le bot · ★★ : jusqu'à 2 de plus · ★ : réussi</p></div>`
      );
    else
      dialog(
        `<div class="result loss"><h3>${gaveUp ? "Abandon" : "Perdu"}</h3><p>${gaveUp ? "" : "Deux propositions incorrectes. "}Les cases fausses sont entourées en rouge. ${optTxt}</p></div>`
      );
  }

  // =============================================================== Duo
  function renderDuoSetup() {
    const ps = ST.players;
    $("#players-list").innerHTML = ps.map((p) => `<option value="${esc(p)}">`).join("");
    if (!$("#duo-p1").value) $("#duo-p1").value = ST.currentPlayer;
    if (!$("#duo-p2").value) $("#duo-p2").value = ps.find((p) => p !== ST.currentPlayer) || "Joueur 2";
  }
  $("#duo-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const a = $("#duo-p1").value.trim();
    const b = $("#duo-p2").value.trim();
    if (!a || !b || a === b) return toast("Deux noms différents, s'il te plaît.");
    startDuo(a, b, { computeDifficulty: $("#duo-difficulty").checked, randomFirst: $("#duo-random-first").checked });
  });

  function startDuo(a, b, opts) {
    ST.ensurePlayer(a);
    ST.ensurePlayer(b);
    stopNet();
    resetUI();
    const first = opts.randomFirst ? (Math.random() < 0.5 ? 0 : 1) : 0;
    G = {
      kind: "duo",
      players: [a, b].map((name) => ({ name, layout: [null, null, null, null, null], sheet: newSheet(), difficulty: null })),
      first,
      turn: first,
      phase: "place",
      placing: 0,
      turnUsed: false,
      computeDifficulty: !!opts.computeDifficulty,
      over: false,
      viewer: 0,
      startedAt: Date.now(),
    };
    persist();
    handoffToPlacement();
  }

  function handoff(title, text, next) {
    $("#handoff-title").textContent = title;
    $("#handoff-text").innerHTML = text;
    $("#btn-handoff").onclick = next;
    go("handoff");
  }

  function handoffToPlacement() {
    const me = G.players[G.placing];
    const other = G.players[1 - G.placing];
    handoff(`${me.name}, à toi de cacher tes gemmes`, `${esc(other.name)} ne doit pas regarder l'écran.`, () => {
      resetUI();
      go("place");
      renderPlace();
    });
  }

  function handoffToTurn() {
    const me = G.players[G.turn];
    const other = G.players[1 - G.turn];
    const isFirst = G.players.every((p) => p.sheet.history.length === 0) && G.phase === "play";
    handoff(
      G.phase === "final" ? `${me.name} : dernière chance !` : `Au tour de ${me.name}`,
      `${isFirst ? `<b>${esc(me.name)}</b> commence (tirage au sort). ` : ""}${esc(other.name)}, passe l'appareil et ne regarde pas la feuille de ${esc(me.name)}.`,
      () => {
        resetUI();
        go("game");
        renderGame();
      }
    );
  }

  function endTurn() {
    G.turn = 1 - G.turn;
    G.turnUsed = false;
    persist();
    handoffToTurn();
  }

  function duoProposal(correct) {
    const p = G.turn;
    if (G.phase === "final") return endDuo(correct ? null : G.first);
    if (!correct) {
      const me = G.players[p].name;
      endDuo(1 - p, `${me} s'est trompé·e de proposition.`);
      return;
    }
    if (p !== G.first) return endDuo(p);
    // Le premier joueur a trouvé : l'adversaire a un dernier tour.
    G.phase = "final";
    G.pendingWinner = p;
    G.turn = 1 - p;
    G.turnUsed = false;
    persist();
    dialog(
      `<div class="result win"><h3>Proposition correcte !</h3><p>Comme ${esc(G.players[p].name)} a commencé, ${esc(G.players[1 - p].name)} a droit à un dernier tour pour proposer et obtenir l'égalité.</p></div>`,
      [{ label: "Passer l'appareil", cls: "primary", action: handoffToTurn }]
    );
  }

  function duoResultText() {
    const r = G.result;
    if (r.winner == null) return `<b>Égalité !</b> Les deux mines ont été trouvées. Rejouez pour vous départager.`;
    return `🏆 <b>${esc(G.players[r.winner].name)}</b> gagne. ${r.reason ? esc(r.reason) : ""}`;
  }

  function endDuo(winner, reason) {
    G.over = true;
    G.phase = "over";
    G.result = { winner, reason };
    G.viewer = G.turn;
    ST.clearCurrent();
    // Difficulté des deux mines (pour les statistiques)
    G.players.forEach((pl) => {
      if (!pl.difficulty) {
        try {
          const d = S.estimateDifficulty(pl.layout);
          pl.difficulty = { total: d.total, level: d.level, beams: d.beams, cells: d.cells };
        } catch (e) {
          pl.difficulty = null;
        }
      }
    });
    G.players.forEach((pl, i) => {
      const opp = G.players[1 - i];
      ST.addGame({
        mode: "duo",
        player: pl.name,
        opponent: opp.name,
        difficulty: opp.difficulty && opp.difficulty.level,
        optimum: opp.difficulty && opp.difficulty.total,
        questions: pl.sheet.history.length,
        beams: pl.sheet.history.filter((h) => h.type === "beam").length,
        cells: pl.sheet.history.filter((h) => h.type === "cell").length,
        proposals: pl.sheet.proposals,
        result: winner == null ? "tie" : winner === i ? "win" : "loss",
        durationSec: Math.round((Date.now() - G.startedAt) / 1000),
      });
    });
    resetUI();
    go("game");
    renderGame();
    dialog(`<div class="result ${winner == null ? "" : "win"}"><h3>Fin de la partie</h3><p>${duoResultText()}</p>
      <p class="small muted">Les deux mines sont maintenant visibles : touche « Voir la partie de… » pour passer de l'une à l'autre.</p></div>`);
  }

  // =============================================================== Duo : écran de placement
  function placeTarget() {
    return G.kind === "net" ? G.place : G.players[G.placing];
  }

  const placeBoard = B.create($("#place-board"), {
    onLabel: () => {},
    onCell: (r, c) => {
      const layout = placeTarget().layout;
      if (gemTap(layout, r, c)) placeChanged();
      renderPlace();
    },
    onHover: (h) => {
      ui.hover = h;
      renderPlaceBoard();
    },
  });

  function renderPlaceBoard() {
    const layout = placeTarget().layout;
    const v = E.validate(layout);
    const bad = new Set();
    v.errors.forEach((e) => e.gems.forEach((g) => bad.add(g)));
    placeBoard.render({ gems: layout, selectedGem: ui.selectedGem, ghost: ghostFor(layout) });
    $$(".gem", $("#place-board")).forEach((el) => el.classList.toggle("invalid", bad.has(Number(el.dataset.gem)) && !el.classList.contains("ghost")));
  }

  let difficultyTimer = null;
  function placeChanged() {
    const pl = placeTarget();
    pl.difficulty = null;
    persist();
    if (G.computeDifficulty) {
      clearTimeout(difficultyTimer);
      difficultyTimer = setTimeout(() => {
        if (E.validate(pl.layout).ok) computePlaceDifficulty();
      }, 450);
    }
  }

  function computePlaceDifficulty() {
    const pl = placeTarget();
    const box = $("#place-difficulty");
    box.innerHTML = `<p class="muted">Calcul en cours…</p>`;
    setTimeout(() => {
      try {
        const d = S.estimateDifficulty(pl.layout);
        pl.difficulty = { total: d.total, level: d.level, beams: d.beams, cells: d.cells, sequence: d.sequence };
        persist();
      } catch (e) {
        pl.difficulty = null;
      }
      renderPlaceDifficulty();
    }, 30);
  }

  function renderPlaceDifficulty() {
    const pl = placeTarget();
    const box = $("#place-difficulty");
    const d = pl.difficulty;
    if (!d) {
      box.innerHTML = E.validate(pl.layout).ok ? "" : `<p class="small muted">Place les 5 gemmes correctement pour lancer le calcul.</p>`;
      return;
    }
    const info = levelInfo(d.level);
    box.innerHTML = `<div class="difficulty"><span class="pill lvl-${info.id} big">${info.name}</span>
      <div><b>${d.total}</b> question${d.total > 1 ? "s" : ""} au minimum<br><span class="small muted">${d.beams} rayon${d.beams > 1 ? "s" : ""}${
      d.cells ? ` + ${d.cells} question${d.cells > 1 ? "s" : ""} de case` : ""
    }${d.sequence ? ` · ex. ${d.sequence.join(", ")}` : ""}</span></div></div>`;
  }

  function renderPlace() {
    const pl = placeTarget();
    $("#place-title").textContent = `${pl.name} : place tes gemmes`;
    const tools = $("#place-tools");
    tools.innerHTML = toolbarHTML(pl.layout, false);
    bindToolbar(tools, () => placeTarget().layout, (changed) => {
      if (changed) placeChanged();
      renderPlace();
    });
    const v = E.validate(pl.layout);
    const msgs = [...new Set(v.errors.map((e) => e.message))];
    const missing = pl.layout.filter((p) => !p).length;
    $("#place-errors").innerHTML =
      (missing ? `<li class="info">Encore ${missing} gemme${missing > 1 ? "s" : ""} à placer.</li>` : "") +
      msgs.map((m) => `<li class="err">${esc(m)}</li>`).join("") +
      (v.ok ? `<li class="ok">✓ Mine valide</li>` : "");
    $("#btn-place-done").disabled = !v.ok;
    $("#place-difficulty-card").hidden = !G.computeDifficulty;
    $("#btn-difficulty").disabled = !v.ok;
    renderPlaceDifficulty();
    renderPlaceBoard();
  }

  $("#btn-place-random").addEventListener("click", () => {
    placeTarget().layout = E.randomLayout();
    placeChanged();
    renderPlace();
  });
  $("#btn-place-clear").addEventListener("click", () => {
    placeTarget().layout = [null, null, null, null, null];
    placeChanged();
    renderPlace();
  });
  $("#btn-difficulty").addEventListener("click", computePlaceDifficulty);
  $("#btn-place-done").addEventListener("click", () => {
    if (!E.validate(placeTarget().layout).ok) return;
    clearTimeout(difficultyTimer);
    if (G.kind === "net") return netCommitMine();
    if (G.placing === 0) {
      G.placing = 1;
      persist();
      handoffToPlacement();
    } else {
      G.phase = "play";
      G.turn = G.first;
      persist();
      handoffToTurn();
    }
  });

  // =============================================================== Clavier (Mac)
  document.addEventListener("keydown", (ev) => {
    if (ev.target.closest("input, select, textarea") || $("#dialog").open) return;
    let layout = null;
    let after = null;
    const cxk = G ? ctx() : null;
    if (currentView === "game" && cxk && !cxk.over && !(G.kind === "net" && ui.netView === "mine")) {
      layout = ctx().sheet.guess;
      after = (changed) => {
        if (changed) persist();
        renderGame();
      };
    } else if (currentView === "place" && G) {
      layout = placeTarget().layout;
      after = (changed) => {
        if (changed) placeChanged();
        renderPlace();
      };
    }
    if (!layout) return;
    const k = ev.key.toLowerCase();
    if (k === "r") after(rotateSelected(layout));
    else if (k === "backspace" || k === "delete") {
      ev.preventDefault();
      after(removeSelected(layout));
    } else if (k === "escape") {
      ui.armed = null;
      ui.selectedGem = null;
      after(false);
    } else if (/^[1-5]$/.test(k)) {
      ui.selectedGem = Number(k) - 1;
      ui.mode = "gem";
      after(false);
    } else if (k === "enter" && ui.armed && currentView === "game") {
      if (ui.armed.type === "beam") fireBeam(ui.armed.label);
      else askCell(ui.armed.r, ui.armed.c);
    }
  });

  // =============================================================== Accueil
  function renderHome() {
    const sel = $("#player-select");
    sel.innerHTML = ST.players.map((p) => `<option ${p === ST.currentPlayer ? "selected" : ""}>${esc(p)}</option>`).join("");
    const cur = ST.current;
    const box = $("#resume-box");
    box.hidden = !cur;
    if (cur) {
      $("#resume-text").textContent =
        cur.kind === "solo"
          ? ` · Solo, ${cur.level.id ? "mine n°" + cur.level.id : "mine aléatoire"}, ${cur.sheet.history.length} question(s)`
          : ` · Duo, ${cur.players[0].name} contre ${cur.players[1].name}`;
    }
    const netGames = NET.localSecrets.all ? Object.values(NET.localSecrets.all()).filter((g) => g.status && g.status !== "over") : [];
    if (netGames.length) {
      const mine = netGames.filter((g) => g.myTurn).length;
      $("#online-card-text").textContent = `${netGames.length} partie${netGames.length > 1 ? "s" : ""} en cours${mine ? ` · ${mine} où c'est à toi` : ""}.`;
    }
    $("#hero-gems").innerHTML = [0, 1, 2, 3, 4].map((g) => `<span style="--i:${g}">${B.gemIcon(g, (g * 3) % E.GEMS[g].orientations.length, 64)}</span>`).join("");
  }
  $("#player-select").addEventListener("change", (ev) => ST.setCurrentPlayer(ev.target.value));
  $("#btn-new-player").addEventListener("click", () => {
    const name = prompt("Nom du nouveau joueur :");
    if (name && name.trim()) {
      ST.setCurrentPlayer(name.trim().slice(0, 24));
      renderHome();
    }
  });
  $("#btn-resume").addEventListener("click", () => {
    stopNet();
    G = ST.current;
    if (!G) return;
    resetUI();
    if (G.kind === "solo") {
      go("game");
      renderGame();
    } else if (G.phase === "place") handoffToPlacement();
    else handoffToTurn();
  });
  $("#btn-discard").addEventListener("click", () =>
    dialog("<h3>Abandonner la partie en cours ?</h3><p>Elle ne sera pas comptée dans les statistiques.</p>", [
      {
        label: "Abandonner",
        cls: "danger",
        action: () => {
          ST.clearCurrent();
          G = null;
          renderHome();
        },
      },
      { label: "Garder", cls: "ghost" },
    ])
  );

  // =============================================================== Niveaux
  function renderLevels() {
    const prog = ST.progress(ST.currentPlayer);
    const el = $("#levels-list");
    if (!LEVELS.length) {
      el.innerHTML = `<p class="card">Aucune mine pré-calculée. Lance <code>node tools/generate-levels.js</code>.</p>`;
      return;
    }
    el.innerHTML = S.LEVELS.map((lv) => {
      const list = LEVELS.filter((l) => l.level === lv.id);
      const done = list.filter((l) => prog[l.id] && prog[l.id].wins).length;
      const starsSum = list.reduce((a, l) => a + ((prog[l.id] && prog[l.id].stars) || 0), 0);
      const range = [...new Set(list.map((l) => l.total))].sort((a, b) => a - b);
      return `<div class="level-block">
        <div class="level-head"><h3><span class="pill lvl-${lv.id}">${lv.name}</span> <span class="muted small">${
        range.length ? (range.length > 1 ? `${range[0]} à ${range[range.length - 1]}` : range[0]) + " questions" : ""
      }</span></h3>
        <span class="small muted">${done}/${list.length} réussies · ${starsSum}/${list.length * 3} ★</span></div>
        <div class="progress"><i style="width:${list.length ? (100 * done) / list.length : 0}%"></i></div>
        <div class="level-grid">${list
          .map((l) => {
            const p = prog[l.id];
            return `<button class="level-card ${p && p.wins ? "done" : ""}" data-level="${l.id}">
              <span class="num">${l.id}</span>
              ${stars((p && p.stars) || 0)}
              <span class="small muted">bot : ${l.total}${p && p.best != null ? ` · toi : ${p.best}` : ""}</span></button>`;
          })
          .join("")}</div></div>`;
    }).join("");
    el.onclick = (ev) => {
      const b = ev.target.closest("[data-level]");
      if (b) startSolo(LEVELS.find((l) => l.id === Number(b.dataset.level)));
    };
  }
  $("#btn-random-solo").addEventListener("click", () => startSolo(null));

  // =============================================================== Tableau de bord
  function renderDashboard() {
    const sel = $("#dash-player");
    const keep = sel.value || "__all";
    sel.innerHTML = `<option value="__all">Tous les joueurs</option>` + ST.players.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
    sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "__all";
    sel.onchange = renderDashboard;
    const who = sel.value === "__all" ? null : sel.value;
    const games = ST.games(who);
    const el = $("#dash-content");
    if (!games.length) {
      el.innerHTML = `<div class="card empty-state"><p>Aucune partie terminée pour l'instant.</p><button class="btn primary" data-go="levels">Jouer une partie solo</button></div>`;
      return;
    }
    const wins = games.filter((g) => g.result === "win");
    const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    const fmt = (v, d) => (v == null ? "–" : v.toFixed(d == null ? 1 : d));
    const soloWins = wins.filter((g) => g.mode === "solo");
    const gaps = soloWins.filter((g) => g.optimum != null).map((g) => g.questions - g.optimum);
    const progPlayers = who ? [who] : ST.players;
    let levelsDone = 0;
    let starsTotal = 0;
    for (const p of progPlayers)
      for (const v of Object.values(ST.progress(p))) {
        if (v.wins) levelsDone++;
        starsTotal += v.stars || 0;
      }
    const tile = (label, value, sub) => `<div class="tile"><span class="tile-label">${label}</span><span class="tile-value">${value}</span>${sub ? `<span class="tile-sub">${sub}</span>` : ""}</div>`;
    let s = `<div class="tiles">
      ${tile("Parties", games.length, `${games.filter((g) => g.mode === "solo").length} solo · ${games.filter((g) => g.mode === "duo").length} duo · ${games.filter((g) => g.mode === "net").length} en ligne`)}
      ${tile("Victoires", Math.round((100 * wins.length) / games.length) + " %", `${wins.length} gagnée${wins.length > 1 ? "s" : ""}`)}
      ${tile("Questions / victoire", fmt(avg(soloWins.map((g) => g.questions))), "en solo, en moyenne")}
      ${tile("Écart à l'optimum", gaps.length ? (avg(gaps) >= 0 ? "+" : "") + fmt(avg(gaps)) : "–", "en solo, par rapport au bot")}
      ${tile("Progression solo", `${levelsDone}${who ? "/" + LEVELS.length : ""}`, `${starsTotal} ★ obtenues`)}
    </div>`;

    // Graphique
    const recent = games.slice(-24);
    s += `<div class="card"><div class="row between wrap"><h3>Dernières parties</h3>
      <div class="legend"><span><i class="lg-bar"></i>Questions posées</span><span><i class="lg-tick"></i>Optimum du bot</span><span><i class="lg-loss"></i>Perdue</span></div></div>
      ${chartSVG(recent)}<div class="chart-tip" id="chart-tip" hidden></div></div>`;

    // Par difficulté
    s += `<div class="card"><h3>Par difficulté</h3><div class="table-wrap"><table><thead><tr><th>Niveau</th><th>Parties</th><th>Victoires</th><th>Questions moy.</th><th>Optimum moy.</th><th>Meilleur écart (solo)</th></tr></thead><tbody>`;
    for (const lv of S.LEVELS) {
      const gs = games.filter((g) => g.difficulty === lv.id);
      if (!gs.length) continue;
      const w = gs.filter((g) => g.result === "win");
      const gp = w.filter((g) => g.mode === "solo" && g.optimum != null).map((g) => g.questions - g.optimum);
      s += `<tr><td><span class="pill lvl-${lv.id}">${lv.name}</span></td><td>${gs.length}</td><td>${w.length} (${Math.round((100 * w.length) / gs.length)} %)</td>
        <td>${fmt(avg(w.map((g) => g.questions)))}</td><td>${fmt(avg(gs.filter((g) => g.optimum != null).map((g) => g.optimum)))}</td><td>${gp.length ? (Math.min(...gp) >= 0 ? "+" : "") + Math.min(...gp) : "–"}</td></tr>`;
    }
    s += `</tbody></table></div></div>`;

    // Classement
    if (!who) {
      const rows = ST.players
        .map((p) => {
          const gs = ST.games(p);
          const w = gs.filter((g) => g.result === "win");
          let st = 0;
          for (const v of Object.values(ST.progress(p))) st += v.stars || 0;
          return { p, n: gs.length, w: w.length, q: avg(w.map((g) => g.questions)), st, duoW: w.filter((g) => g.mode !== "solo").length };
        })
        .filter((r) => r.n)
        .sort((a, b) => b.st - a.st || b.w - a.w);
      s += `<div class="card"><h3>Classement des joueurs</h3><div class="table-wrap"><table><thead><tr><th>#</th><th>Joueur</th><th>Parties</th><th>Victoires</th><th>Duels gagnés</th><th>Questions moy.</th><th>★</th></tr></thead><tbody>
        ${rows
          .map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.p)}</b></td><td>${r.n}</td><td>${r.w}</td><td>${r.duoW}</td><td>${fmt(r.q)}</td><td>${r.st}</td></tr>`)
          .join("")}</tbody></table></div></div>`;
    }

    // Historique
    const resTxt = { win: "Gagnée", loss: "Perdue", tie: "Égalité" };
    s += `<div class="card"><h3>Historique</h3><div class="table-wrap"><table><thead><tr><th>Date</th><th>Joueur</th><th>Mode</th><th>Mine</th><th>Questions</th><th>Optimum</th><th>Résultat</th><th>Durée</th></tr></thead><tbody>
      ${games
        .slice()
        .reverse()
        .slice(0, 60)
        .map((g) => {
          const d = new Date(g.date);
          const mine = g.mode === "solo" ? (g.levelId ? "n°" + g.levelId : "aléatoire") : "vs " + esc(g.opponent);
          return `<tr><td>${d.toLocaleDateString("fr-FR")} ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</td>
            <td>${esc(g.player)}</td><td>${MODE_TXT[g.mode] || g.mode}${g.mode === "net" && g.verified === false ? " ⚠️" : ""}</td><td>${mine} ${g.difficulty ? `<span class="pill small lvl-${g.difficulty}">${levelInfo(g.difficulty).name}</span>` : ""}</td>
            <td>${g.questions}</td><td>${g.optimum == null ? "–" : g.optimum}</td><td class="res-${g.result}">${resTxt[g.result]}</td><td>${formatDuration(g.durationSec)}</td></tr>`;
        })
        .join("")}</tbody></table></div></div>`;
    el.innerHTML = s;
    bindChart(recent);
  }

  const MODE_TXT = { solo: "Solo", duo: "Duo", net: "En ligne" };

  function formatDuration(sec) {
    if (sec == null) return "–";
    if (sec >= 86400) return `${Math.round(sec / 86400)} j`;
    if (sec >= 3600) return `${Math.floor(sec / 3600)} h ${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}`;
    const m = Math.floor(sec / 60);
    return m ? `${m} min ${String(sec % 60).padStart(2, "0")}` : `${sec} s`;
  }

  function chartSVG(games) {
    const W = 640;
    const H = 220;
    const pad = { l: 34, r: 10, t: 12, b: 26 };
    const max = Math.max(6, ...games.map((g) => Math.max(g.questions, g.optimum || 0))) + 1;
    const n = games.length;
    const slot = (W - pad.l - pad.r) / Math.max(n, 1);
    const bw = Math.min(26, slot * 0.62);
    const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Questions posées lors des dernières parties">`;
    const step = max > 14 ? 4 : 2;
    for (let v = 0; v <= max; v += step) s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" class="gridline"/><text x="${pad.l - 8}" y="${y(v)}" class="axis-label" text-anchor="end">${v}</text>`;
    games.forEach((g, i) => {
      const cx = pad.l + slot * (i + 0.5);
      const top = y(g.questions);
      const h = Math.max(0, y(0) - top);
      const r = Math.min(4, h);
      s += `<g class="bar-g" data-i="${i}"><rect x="${cx - slot / 2}" y="${pad.t}" width="${slot}" height="${H - pad.t - pad.b}" class="hit"/>
        <path d="M${cx - bw / 2} ${y(0)}V${top + r}q0 -${r} ${r} -${r}H${cx + bw / 2 - r}q${r} 0 ${r} ${r}V${y(0)}Z" class="bar ${g.result === "win" ? "" : "loss"}"/>
        ${g.optimum != null ? `<line x1="${cx - bw / 2 - 3}" x2="${cx + bw / 2 + 3}" y1="${y(g.optimum)}" y2="${y(g.optimum)}" class="opt-tick"/>` : ""}</g>`;
    });
    s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(0)}" y2="${y(0)}" class="baseline"/>`;
    s += `<text x="${pad.l}" y="${H - 6}" class="axis-label">plus ancienne</text><text x="${W - pad.r}" y="${H - 6}" class="axis-label" text-anchor="end">plus récente</text></svg>`;
    return s;
  }

  function bindChart(games) {
    const tip = $("#chart-tip");
    const svg = $(".chart");
    if (!svg) return;
    svg.addEventListener("pointermove", (ev) => {
      const g = ev.target.closest(".bar-g");
      $$(".bar-g", svg).forEach((x) => x.classList.toggle("on", x === g));
      if (!g) return (tip.hidden = true);
      const d = games[Number(g.dataset.i)];
      const date = new Date(d.date).toLocaleDateString("fr-FR");
      tip.innerHTML = `<b>${d.mode === "solo" ? (d.levelId ? "Mine n°" + d.levelId : "Mine aléatoire") : (d.mode === "net" ? "En ligne vs " : "Duo vs ") + esc(d.opponent)}</b><br>${esc(d.player)} · ${date}<br>
        ${d.questions} question${d.questions > 1 ? "s" : ""}${d.optimum != null ? ` · optimum ${d.optimum}` : ""} · ${{ win: "gagnée", loss: "perdue", tie: "égalité" }[d.result]}`;
      tip.hidden = false;
      const box = svg.parentElement.getBoundingClientRect();
      const rb = g.getBoundingClientRect();
      tip.style.left = Math.min(box.width - 190, Math.max(0, rb.left - box.left + rb.width / 2 - 90)) + "px";
      tip.style.top = rb.top - box.top + 40 + "px";
    });
    svg.addEventListener("pointerleave", () => {
      tip.hidden = true;
      $$(".bar-g", svg).forEach((x) => x.classList.remove("on"));
    });
  }

  $("#btn-export").addEventListener("click", () => {
    const blob = new Blob([ST.exportJSON()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ilakaka-mine-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#file-import").addEventListener("change", async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      ST.importJSON(await f.text());
      toast("Données importées et fusionnées.");
      renderDashboard();
    } catch (e) {
      toast("Fichier invalide.");
    }
    ev.target.value = "";
  });
  $("#btn-reset").addEventListener("click", () =>
    dialog("<h3>Tout effacer ?</h3><p>Joueurs, scores, progression et partie en cours seront supprimés de cet appareil.</p>", [
      {
        label: "Tout effacer",
        cls: "danger",
        action: () => {
          ST.reset();
          G = null;
          renderDashboard();
        },
      },
      { label: "Annuler", cls: "ghost" },
    ])
  );

  // =============================================================== Règles
  function renderRules() {
    const combos = [
      ["W", "R", "J", "B"],
      ["RW", "JW", "BW"],
      ["JR", "BJ", "BR", "BJR"],
      ["JRW", "BRW", "BJW", "BJRW"],
    ];
    const label = (k) => k.split("").map((ch) => ({ W: "blanc", R: "rouge", J: "jaune", B: "bleu" })[ch]).join(" + ");
    $("#rules-content").innerHTML = `
      <div class="card"><h3>But du jeu</h3>
        <p>Une mine de 10 × 8 cases cache 5 gemmes : <b>2 blanches, 1 rouge, 1 jaune et 1 bleue</b>. Retrouve leur position exacte en posant le moins de questions possible.</p>
        <div class="gem-gallery">${E.GEMS.map((g, i) => `<figure>${B.gemIcon(i, 0, 72)}<figcaption>${g.name}</figcaption></figure>`).join("")}</div></div>
      <div class="card"><h3>Placement</h3><ul>
        <li>Les coins des gemmes tombent sur les coins de la grille, les gemmes peuvent tourner mais pas se retourner.</li>
        <li>Elles peuvent toucher le bord, sans dépasser.</li>
        <li>Deux gemmes ne peuvent pas être côte à côte : elles ne se touchent que par un coin.</li>
        <li>Aucune gemme n'est entièrement cachée derrière les autres : chacune est la première touchée depuis au moins un point du bord.</li></ul></div>
      <div class="card"><h3>Questions</h3><ul>
        <li><b>Rayon</b> : choisis un point du bord (1 à 18, A à R). Le rayon avance tout droit, tourne de 90° sur le côté penché d'une gemme et fait demi-tour sur un côté droit. On t'annonce son point de sortie et sa couleur.</li>
        <li><b>Case</b> : « Qu'y a-t-il en E4 ? » ; la réponse est « rien » ou la couleur de la gemme.</li>
        <li>Chaque question compte. Les réponses déjà obtenues restent visibles dans la liste.</li></ul></div>
      <div class="card"><h3>Couleur du rayon</h3><p>Le rayon prend la couleur de chaque gemme touchée ; seule la première rencontre avec chaque couleur compte.</p>
        <div class="color-table">${combos
          .map((row) => row.map((k) => `<div class="color-cell">${chip(k)}<b>${E.COLORS[k].name}</b><span class="small muted">${label(k)}</span></div>`).join(""))
          .join("")}<div class="color-cell">${chip("")}<b>incolore</b><span class="small muted">aucune gemme</span></div></div>
        <p class="small muted">« Orange clair » (rouge + jaune + blanc) n'est pas illustré dans le livret ; il suit la logique des autres mélanges avec le blanc.</p></div>
      <div class="card"><h3>Fin de partie</h3><ul>
        <li><b>Solo</b> : place les 5 gemmes sur ta feuille puis valide. Tu as droit à deux propositions. ★★★ si tu fais aussi bien que le bot.</li>
        <li><b>Duo</b> : proposer utilise ton tour ; une erreur fait perdre immédiatement. Si le premier joueur trouve, l'autre a un dernier tour pour arracher l'égalité.</li></ul></div>
      <div class="card"><h3>Commandes</h3><ul>
        <li>Touche un point du bord deux fois (ou une fois puis « Envoyer ») pour tirer un rayon.</li>
        <li>Mode 💎 : choisis une gemme, touche la grille pour la poser, ⟳ pour la tourner. Mode ✕ : note les cases vides ✕ ou occupées ◯. Mode ? : question de case.</li>
        <li>Sur Mac : <kbd>1</kbd>–<kbd>5</kbd> choisir une gemme, <kbd>R</kbd> tourner, <kbd>Suppr</kbd> retirer, <kbd>Entrée</kbd> confirmer, <kbd>Échap</kbd> annuler.</li></ul></div>`;
  }

  // =============================================================== Duo en ligne
  const NET = window.IlakakaNet;
  let NETC = null; // client réseau (après connexion)
  let netReady = null;
  let netStop = null;
  const netConfigured = () => !!(window.ILAKAKA_NET_BACKEND_FACTORY || window.ILAKAKA_FIREBASE_CONFIG);
  const emptyLayout = () => [null, null, null, null, null];
  const NET_STATUS = { waiting: "en attente d'un adversaire", placing: "placement des gemmes", play: "en cours", final: "dernier tour", over: "terminée" };

  function ensureNet() {
    if (!netReady) {
      netReady = (async () => {
        let backend;
        if (window.ILAKAKA_NET_BACKEND_FACTORY) backend = window.ILAKAKA_NET_BACKEND_FACTORY();
        else {
          if (location.protocol === "file:") throw new Error("Le mode en ligne fonctionne depuis le site publié (https), pas en ouvrant le fichier index.html.");
          backend = await NET.firebaseBackend(window.ILAKAKA_FIREBASE_CONFIG);
        }
        const client = NET.createClient(backend, NET.localSecrets);
        await client.init();
        NETC = client;
        return client;
      })().catch((e) => {
        netReady = null;
        throw e;
      });
    }
    return netReady;
  }

  function stopNet() {
    if (netStop) netStop();
    netStop = null;
    document.title = "Ilakaka Mine";
  }

  function presence(d) {
    return d.other && d.other.uid ? `<span class="presence ${d.other.online ? "on" : ""}">${d.other.online ? "en ligne" : "hors ligne"}</span>` : "";
  }

  function netPendingText(d) {
    const m = d.myPending;
    if (!m) return "Envoi…";
    if (m.type === "beam") return `Rayon <b>${m.q}</b> envoyé : en attente de la réponse de ${esc(d.oppName)}…`;
    if (m.type === "cell") return `Question « qu'y a-t-il en <b>${m.q}</b> ? » envoyée : en attente de ${esc(d.oppName)}…`;
    return `Proposition envoyée : ${esc(d.oppName)} vérifie…`;
  }

  function netToggleClick(ev) {
    const t = ev.target.closest("[data-net]");
    if (!t) return false;
    ui.netView = t.dataset.net;
    ui.armed = null;
    ui.highlight = null;
    renderGame();
    return true;
  }

  // ---------------------------------------------------------- Écran « Duo en ligne »
  async function renderOnline() {
    const ok = netConfigured();
    $("#online-unconfigured").hidden = ok;
    $("#online-main").hidden = !ok;
    if (!ok) return;
    const name = $("#net-name");
    if (!name.value) name.value = ST.currentPlayer;
    const box = $("#online-games");
    box.innerHTML = `<p class="muted small">Connexion…</p>`;
    try {
      await ensureNet();
    } catch (e) {
      box.innerHTML = `<p class="err-text">${esc(e.message)}</p>`;
      return;
    }
    const list = NET.localSecrets.list(NETC.uid).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    box.innerHTML = list.length
      ? `<ul class="net-games">${list
          .map((g) => {
            const st = g.status || "waiting";
            const turn = g.myTurn && st !== "over" ? `<span class="pill warn">à toi</span>` : "";
            return `<li><div><b class="mono">${g.code}</b> ${g.oppName ? "contre " + esc(g.oppName) : ""} ${turn}
              <div class="small muted">${NET_STATUS[st] || st}</div></div>
              <div class="row"><button class="btn" data-open="${g.code}">Ouvrir</button>${
                st === "over" ? `<button class="btn ghost" data-forget="${g.code}" title="Retirer de la liste">✕</button>` : ""
              }</div></li>`;
          })
          .join("")}</ul>`
      : `<p class="muted small">Aucune partie pour l'instant.</p>`;
    box.onclick = (ev) => {
      const o = ev.target.closest("[data-open]");
      const f = ev.target.closest("[data-forget]");
      if (o) openNetGame(o.dataset.open);
      if (f) {
        NET.localSecrets.remove(f.dataset.forget, NETC.uid);
        renderOnline();
      }
    };
  }

  function netName() {
    const name = ($("#net-name").value || "").trim().slice(0, 24) || ST.currentPlayer;
    ST.setCurrentPlayer(name);
    return name;
  }

  $("#net-create").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = ev.target.querySelector("button");
    btn.disabled = true;
    try {
      await ensureNet();
      const { code } = await NETC.createRoom(netName());
      NETC.saveSecret(code, { computeDifficulty: $("#net-difficulty").checked });
      openNetGame(code);
    } catch (e) {
      toast(e.message);
    } finally {
      btn.disabled = false;
    }
  });

  $("#net-join").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const code = NET.normalizeCode($("#net-code").value);
    if (code.length !== NET.CODE_LENGTH) return toast(`Le code fait ${NET.CODE_LENGTH} caractères.`);
    const btn = ev.target.querySelector("button");
    btn.disabled = true;
    try {
      await ensureNet();
      await NETC.joinRoom(code, netName());
      NETC.saveSecret(code, { computeDifficulty: $("#net-difficulty").checked });
      $("#net-code").value = "";
      openNetGame(code);
    } catch (e) {
      toast(e.message);
    } finally {
      btn.disabled = false;
    }
  });
  $("#net-code").addEventListener("input", (ev) => (ev.target.value = NET.normalizeCode(ev.target.value)));

  // ---------------------------------------------------------- Salle d'attente
  function joinLink(code) {
    return `${location.origin}${location.pathname}#rejoindre=${code}`;
  }
  function showLobby(title, text, opts) {
    opts = opts || {};
    $("#lobby-title").textContent = title;
    $("#lobby-text").innerHTML = text || "";
    $("#lobby-icon").textContent = opts.icon || "🌐";
    $("#lobby-share").hidden = !opts.share;
    if (opts.share) {
      $("#lobby-code").textContent = G.code;
      $("#lobby-link").textContent = joinLink(G.code);
      $("#lobby-native-share").hidden = !navigator.share;
    }
    if (currentView !== "lobby") go("lobby");
  }
  $("#lobby-copy").addEventListener("click", async () => {
    const link = joinLink(G.code);
    try {
      await navigator.clipboard.writeText(link);
      toast("Lien copié : envoie-le à ton adversaire.");
    } catch (e) {
      prompt("Copie ce lien :", link);
    }
  });
  $("#lobby-native-share").addEventListener("click", () =>
    navigator
      .share({ title: "Ilakaka Mine", text: `Viens jouer à Ilakaka Mine avec moi ! Code : ${G.code}`, url: joinLink(G.code) })
      .catch(() => {})
  );

  // ---------------------------------------------------------- Ouvrir / suivre une partie
  async function openNetGame(code) {
    await ensureNet();
    stopNet();
    resetUI();
    const s = NETC.secret(code);
    if (!s) return toast("Partie inconnue sur cet appareil.");
    G = {
      kind: "net",
      code,
      p: s.p,
      sheet: { guess: (s.sheet && s.sheet.guess) || emptyLayout(), marks: (s.sheet && s.sheet.marks) || {}, cellAnswers: {}, history: [], proposals: 0 },
      place: { name: s.name || ST.currentPlayer, layout: s.draft || emptyLayout(), difficulty: null },
      computeDifficulty: s.computeDifficulty !== false,
      room: null,
      d: null,
      over: false,
    };
    showLobby("Connexion à la partie…", "");
    netStop = NETC.watch(code, syncNet);
  }

  function syncNet(room) {
    if (!G || G.kind !== "net") return;
    if (!room) return showLobby("Partie introuvable", "Cette partie n'existe plus.", { icon: "❓" });
    const prev = G.d;
    const d = NET.derive(room, G.p);
    G.room = room;
    G.d = d;
    G.over = d.over;

    // Feuille : questions et réponses reçues
    G.sheet.history = d.history;
    const ca = {};
    for (const h of d.history) {
      if (h.type !== "cell") continue;
      const k = key(h.r, h.c);
      ca[k] = h.color;
      if (!h.color && !G.sheet.marks[k]) G.sheet.marks[k] = "x";
    }
    G.sheet.cellAnswers = ca;
    G.sheet.proposals = d.proposals.filter((m) => m.by === G.p).length;
    const s = NETC.saveSecret(G.code, { status: d.status, oppName: d.oppName, myTurn: d.myTurn });

    // Notifications
    if (prev && !prev.myTurn && d.myTurn && !d.over) {
      toast(d.status === "final" ? "Dernier tour : propose ta solution !" : "À toi de jouer !");
      if (navigator.vibrate) navigator.vibrate(80);
    }
    document.title = d.myTurn && !d.over ? "● À toi de jouer · Ilakaka Mine" : "Ilakaka Mine";
    if (prev) {
      const before = prev.proposals.filter((m) => m.by === G.p && m.answer).length;
      const mine = d.proposals.filter((m) => m.by === G.p && m.answer);
      if (mine.length > before && mine[mine.length - 1].answer.correct && d.status === "final")
        dialog(`<div class="result win"><h3>Proposition correcte !</h3><p>Comme tu as commencé, ${esc(d.oppName)} a droit à un dernier tour pour proposer et obtenir l'égalité.</p></div>`);
    }

    // Aiguillage entre salle d'attente, placement et partie
    const inNet = ["lobby", "place", "game"].includes(currentView);
    if (d.status === "waiting") {
      if (inNet)
        showLobby("En attente de ton adversaire", "Envoie-lui ce code ou ce lien. La partie démarre dès qu'il ou elle la rejoint.", { share: true, icon: "📨" });
    } else if (d.status === "placing") {
      if (!s.layout) {
        if (inNet && currentView !== "place") go("place");
        if (currentView === "place") renderPlace();
      } else if (inNet)
        showLobby("Ta mine est prête", `En attente que <b>${esc(d.oppName)}</b> termine son placement… ${presence(d)}`, { icon: "⏳" });
    } else if (inNet) {
      if (currentView !== "game") go("game");
      renderGame();
    }
    if (d.over) finishNet(d);
  }

  async function netAsk(type, q) {
    if (G.sending) return;
    G.sending = true;
    ui.armed = null;
    renderGame();
    try {
      await NETC.ask(G.code, type, q);
    } catch (e) {
      toast("Envoi impossible : " + e.message);
    } finally {
      G.sending = false;
      if (currentView === "game") renderGame();
    }
  }

  async function netPropose(guess) {
    if (!G.d.myTurn || G.d.pending || G.sending) return toast(cannotAskMessage());
    G.sending = true;
    renderGame();
    try {
      await NETC.propose(G.code, guess);
    } catch (e) {
      toast("Envoi impossible : " + e.message);
    } finally {
      G.sending = false;
      if (currentView === "game") renderGame();
    }
  }

  async function netCommitMine() {
    const btn = $("#btn-place-done");
    btn.disabled = true;
    try {
      await NETC.commitMine(G.code, G.place.layout);
      NETC.saveSecret(G.code, { draft: null });
      if (G.room) syncNet(G.room);
    } catch (e) {
      toast("Envoi impossible : " + e.message);
      btn.disabled = false;
    }
  }

  function netResult(d) {
    const me = G.p;
    const r = d.result || {};
    const opp = esc(d.oppName);
    const head = d.winner === null ? "Égalité !" : d.winner === me ? "🏆 Victoire !" : "Défaite";
    const why = {
      abandon: r.by === me ? "Tu as abandonné." : `${opp} a abandonné.`,
      proposition: d.winner === me ? `${opp} s'est trompé·e de proposition.` : "Ta proposition était fausse.",
      trouve: d.winner === me ? "Tu as trouvé la mine !" : `${opp} a trouvé ta mine.`,
      egalite: "Vous avez trouvé tous les deux : rejouez pour vous départager !",
      pass: d.winner === me ? `${opp} n'a pas trouvé au dernier tour.` : "Tu n'as pas trouvé au dernier tour.",
    }[r.reason] || "";
    return { head, why };
  }

  function verificationHTML(v, d) {
    if (!v || v.ok === null) return `<p class="small muted">Vérification en attente de la révélation de la mine de ${esc(d.oppName)}…</p>`;
    if (v.ok) return `<p class="small verified">✓ Partie vérifiée : la mine de ${esc(d.oppName)} correspond à son empreinte et toutes ses réponses étaient exactes.</p>`;
    return `<div class="small err-text">⚠️ Incohérences détectées :<ul>${v.issues.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`;
  }

  async function finishNet(d) {
    const s = NETC.secret(G.code);
    if (s.recorded || G.finishing || !d.oppReveal) return;
    G.finishing = true;
    const code = G.code;
    try {
      const v = await NET.verify(G.room, G.p);
      let diff = null;
      try {
        diff = S.estimateDifficulty(d.oppReveal.layout);
      } catch (e) {
        diff = null;
      }
      ST.ensurePlayer(d.myName);
      ST.addGame({
        mode: "net",
        player: d.myName,
        opponent: d.oppName,
        difficulty: diff && diff.level,
        optimum: diff && diff.total,
        questions: d.history.length,
        beams: d.history.filter((h) => h.type === "beam").length,
        cells: d.history.filter((h) => h.type === "cell").length,
        proposals: G.sheet.proposals,
        result: d.winner === null ? "tie" : d.winner === G.p ? "win" : "loss",
        verified: v.ok,
        durationSec: s.createdAt ? Math.round((Date.now() - s.createdAt) / 1000) : null,
      });
      NETC.saveSecret(code, { recorded: true, verification: v });
      if (G && G.code === code && currentView === "game") {
        ui.reveal = "mine";
        renderGame();
        const res = netResult(d);
        dialog(`<div class="result ${d.winner === G.p ? "win" : ""}"><h3>${res.head}</h3><p>${res.why}</p>${verificationHTML(v, d)}
          <p class="small muted">Touche « Vraie mine » puis le bord pour revoir les trajets des rayons dans la mine de ${esc(d.oppName)}.</p></div>`);
      }
    } finally {
      if (G) G.finishing = false;
    }
  }

  function renderNetActions(el, cx, placed) {
    const d = cx.net;
    const opp = esc(d.oppName);
    let s = "";
    if (d.over) {
      const res = netResult(d);
      const v = NETC.secret(G.code).verification;
      s += `<p><b>${res.head}</b> ${res.why}</p>${verificationHTML(v, d)}
        <button class="btn primary" data-a="netnew">Nouvelle partie en ligne</button>
        <button class="btn ghost" data-go="home">Menu</button>`;
    } else if (d.status === "final") {
      s += d.myTurn
        ? `<p class="small"><b>${opp}</b> a trouvé ta mine ! C'est ton dernier tour : propose ta solution pour arracher l'égalité.</p>
          <button class="btn primary" data-a="propose" ${placed < 5 || d.pending ? "disabled" : ""}>Proposer ma solution</button>
          <button class="btn ghost" data-a="netpass">Je n'ai pas trouvé</button>`
        : `<p>Tu as trouvé ! <b>${opp}</b> a un dernier tour pour égaliser… ${presence(d)}</p>`;
    } else if (d.myPending || G.sending) {
      s += `<p>⏳ ${netPendingText(d)}</p>`;
    } else if (d.myTurn) {
      s += `<button class="btn primary" data-a="propose" ${placed < 5 ? "disabled" : ""}>Proposer ma solution</button>
        <p class="small muted">Une question par tour : un rayon, une case, ou une proposition. Une proposition fausse fait perdre immédiatement.</p>`;
    } else {
      s += `<p>Au tour de <b>${opp}</b> ${presence(d)}</p><p class="small muted">Tu peux continuer à remplir ta feuille. Tu recevras « À toi de jouer » sur cette page.</p>`;
    }
    if (!d.over) s += `<button class="btn danger ghost" data-a="netquit">Abandonner</button><p class="small muted">Code de la partie : <b class="mono">${G.code}</b></p>`;
    el.innerHTML = s;
    el.onclick = (ev) => {
      const a = ev.target.closest("[data-a]");
      if (!a || a.disabled) return;
      const act = a.dataset.a;
      if (act === "propose") propose();
      else if (act === "netpass") NETC.pass(G.code).catch((e) => toast(e.message));
      else if (act === "netnew") go("online");
      else if (act === "netquit")
        dialog(`<h3>Abandonner ?</h3><p>${opp} gagnera la partie.</p>`, [
          { label: "Abandonner", cls: "danger", action: () => NETC.abandon(G.code).catch((e) => toast(e.message)) },
          { label: "Continuer", cls: "ghost" },
        ]);
    };
  }

  // =============================================================== Démarrage
  const joinMatch = /rejoindre=([A-Za-z0-9]+)/.exec(location.hash);
  if (joinMatch) {
    go("online", { replace: true });
    $("#net-code").value = NET.normalizeCode(joinMatch[1]);
    toast("Indique ton nom puis touche « Rejoindre ».");
  } else go(VIEW_OF[location.hash.slice(1)] || "home", { replace: true });
})();
