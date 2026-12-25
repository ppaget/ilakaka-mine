/*
 * Ilakaka Mine — sauvegarde locale (localStorage) des joueurs, scores, progression
 * et parties en cours. Les données restent sur l'appareil ; l'export JSON permet
 * de les transférer (ex. du Mac vers l'iPhone).
 */
(function (root) {
  "use strict";
  const KEY = "ilakaka-mine-v1";
  const OLD_KEY = "orapa-mine-v1"; // ancien nom du jeu : sauvegarde reprise automatiquement

  const empty = () => ({
    version: 1,
    currentPlayer: "Joueur 1",
    players: ["Joueur 1"],
    games: [],
    progress: {}, // { joueur: { levelId: { best, stars, wins } } }
    current: null, // partie en cours (solo ou duo)
  });

  let data = load();

  // Un autre onglet a modifié la sauvegarde : on la relit pour ne pas l'écraser.
  if (root.addEventListener)
    root.addEventListener("storage", (e) => {
      if (e.key === KEY) data = load();
    });

  function load() {
    try {
      const ls = root.localStorage;
      let raw = ls && ls.getItem(KEY);
      if (!raw && ls && ls.getItem(OLD_KEY)) {
        raw = ls.getItem(OLD_KEY);
        ls.setItem(KEY, raw);
        ls.removeItem(OLD_KEY);
      }
      if (!raw) return empty();
      return Object.assign(empty(), JSON.parse(raw));
    } catch (e) {
      console.warn("Sauvegarde illisible, nouvelle sauvegarde créée.", e);
      return empty();
    }
  }

  function save() {
    try {
      root.localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {
      console.warn("Impossible d'enregistrer (navigation privée ?)", e);
    }
  }

  const Storage = {
    get data() {
      return data;
    },

    // ---- Joueurs
    get currentPlayer() {
      return data.currentPlayer;
    },
    setCurrentPlayer(name) {
      data = load(); // relire : un autre onglet a pu écrire entre-temps
      name = String(name || "").trim();
      if (!name) return;
      if (!data.players.includes(name)) data.players.push(name);
      data.currentPlayer = name;
      save();
    },
    ensurePlayer(name) {
      data = load(); // relire : un autre onglet a pu écrire entre-temps
      name = String(name || "").trim();
      if (name && !data.players.includes(name)) {
        data.players.push(name);
        save();
      }
      return name;
    },
    get players() {
      return data.players.slice();
    },

    // ---- Parties terminées
    addGame(game) {
      data = load(); // relire : un autre onglet a pu écrire entre-temps
      game.id = Date.now() + "-" + Math.random().toString(36).slice(2, 7);
      game.date = new Date().toISOString();
      data.games.push(game);
      save();
      return game;
    },
    games(player) {
      return player ? data.games.filter((g) => g.player === player) : data.games.slice();
    },

    // ---- Progression du mode solo
    progress(player) {
      return data.progress[player || data.currentPlayer] || {};
    },
    recordLevel(player, levelId, questions, stars, won) {
      data = load(); // relire : un autre onglet a pu écrire entre-temps
      const p = (data.progress[player] = data.progress[player] || {});
      const cur = p[levelId] || { best: null, stars: 0, wins: 0, plays: 0 };
      cur.plays++;
      if (won) {
        cur.wins++;
        cur.best = cur.best == null ? questions : Math.min(cur.best, questions);
        cur.stars = Math.max(cur.stars, stars);
      }
      p[levelId] = cur;
      save();
      return cur;
    },

    // ---- Partie en cours
    saveCurrent(state) {
      data = load(); // relire : un autre onglet a pu écrire entre-temps
      data.current = state;
      save();
    },
    get current() {
      return data.current;
    },
    clearCurrent() {
      data = load(); // relire : un autre onglet a pu écrire entre-temps
      data.current = null;
      save();
    },

    // ---- Import / export / remise à zéro
    exportJSON() {
      return JSON.stringify(data, null, 2);
    },
    importJSON(text) {
      const obj = JSON.parse(text);
      if (!obj || !Array.isArray(obj.games) || !Array.isArray(obj.players)) throw new Error("Fichier invalide");
      // Fusion : on garde ce qui existe et on ajoute les parties inconnues.
      const ids = new Set(data.games.map((g) => g.id));
      for (const g of obj.games) if (!ids.has(g.id)) data.games.push(g);
      for (const p of obj.players) if (!data.players.includes(p)) data.players.push(p);
      for (const [player, levels] of Object.entries(obj.progress || {})) {
        const mine = (data.progress[player] = data.progress[player] || {});
        for (const [id, v] of Object.entries(levels)) {
          const cur = mine[id];
          if (!cur) mine[id] = v;
          else {
            cur.plays = (cur.plays || 0) + (v.plays || 0);
            cur.wins = (cur.wins || 0) + (v.wins || 0);
            cur.stars = Math.max(cur.stars || 0, v.stars || 0);
            if (v.best != null) cur.best = cur.best == null ? v.best : Math.min(cur.best, v.best);
          }
        }
      }
      data.games.sort((a, b) => (a.date < b.date ? -1 : 1));
      save();
    },
    reset() {
      data = empty();
      save();
    },
  };

  root.IlakakaStorage = Storage;
})(typeof self !== "undefined" ? self : this);
