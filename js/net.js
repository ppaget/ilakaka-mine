/*
 * Ilakaka Mine — protocole du mode « duo en ligne ».
 *
 * Principe (comme le jeu physique) : chaque joueur garde SA mine sur SON appareil.
 *  - Le prospecteur envoie une question (« rayon 15 », « E4 ? », une proposition).
 *  - L'appareil du maître du jeu (l'adversaire) calcule la réponse avec sa mine
 *    et l'écrit dans la partie. La mine ne circule jamais pendant la partie.
 *  - Au début, chacun publie une empreinte SHA-256 de sa mine (+ un sel secret).
 *    À la fin, les mines sont révélées : chaque appareil vérifie l'empreinte et
 *    recalcule toutes les réponses reçues. Une triche est donc toujours détectée.
 *
 * Le transport est abstrait (« backend ») : Firebase Realtime Database en production,
 * un faux backend en mémoire pour les tests.
 *
 * Structure d'une partie (rooms/<CODE>) :
 *   v, createdAt, updatedAt
 *   status : waiting | placing | play | final | over
 *   first  : 0 | 1          (joueur qui commence, tiré au sort)
 *   turn   : 0 | 1
 *   players/p0, players/p1 : { uid, name, online, hash, ready, reveal: { layout, salt } }
 *   moves/<id> : { by, type: beam | cell | propose, q, layout, at, answer }
 *   result : { winner: 0 | 1 | -1 (égalité), reason, by }
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.IlakakaNet = factory(root.IlakakaEngine);
})(typeof self !== "undefined" ? self : this, function (E) {
  "use strict";

  const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sans 0/O, 1/I/L
  const CODE_LENGTH = 6;

  function subtle() {
    if (typeof crypto !== "undefined" && crypto.subtle) return crypto.subtle;
    if (typeof require === "function") return require("crypto").webcrypto.subtle;
    throw new Error("Chiffrement indisponible : le mode en ligne nécessite une page en https.");
  }
  function randomBytes(n) {
    const a = new Uint8Array(n);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(a);
    else require("crypto").webcrypto.getRandomValues(a);
    return a;
  }
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

  async function mineHash(layout, salt) {
    const data = new TextEncoder().encode(JSON.stringify(layout) + ":" + salt);
    return hex(await subtle().digest("SHA-256", data));
  }

  function newCode() {
    const bytes = randomBytes(CODE_LENGTH);
    return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  }
  function normalizeCode(code) {
    return String(code || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, CODE_LENGTH);
  }

  /** Les tableaux peuvent revenir de la base sous forme d'objets {0:…,1:…}. */
  function asLayout(v) {
    if (!v) return null;
    const arr = Array.isArray(v) ? v : Object.keys(v).sort((a, b) => a - b).map((k) => v[k]);
    return arr.map((p) => (p ? (Array.isArray(p) ? p.map(Number) : [0, 1, 2].map((i) => Number(p[i]))) : null));
  }

  function sortedMoves(room) {
    const m = (room && room.moves) || {};
    return Object.keys(m)
      .sort()
      .map((id) => Object.assign({ id }, m[id]));
  }

  /**
   * État dérivé d'une partie, vu par le joueur `p`.
   */
  function derive(room, p) {
    const opp = 1 - p;
    const status = (room && room.status) || "waiting";
    const players = (room && room.players) || {};
    const me = players["p" + p] || {};
    const other = players["p" + opp] || {};
    const moves = sortedMoves(room);
    const pending = moves.find((m) => !m.answer && m.type !== "pass") || null;
    const historyOf = (who) => {
      const out = [];
      for (const m of moves) {
        if (m.by !== who || !m.answer || (m.type !== "beam" && m.type !== "cell")) continue;
        const n = out.length + 1;
        if (m.type === "beam") out.push({ n, type: "beam", from: m.q, to: m.answer.to, key: m.answer.key || "" });
        else {
          const rc = E.parseCell(m.q);
          const color = m.answer.color && m.answer.color !== "none" ? m.answer.color : null;
          out.push({ n, type: "cell", cell: m.q, r: rc.r, c: rc.c, color });
        }
      }
      return out;
    };
    const result = room && room.result;
    return {
      status,
      p,
      opp,
      me,
      other,
      myName: me.name || "",
      oppName: other.name || "",
      first: room && room.first,
      turn: room && room.turn,
      myTurn: (status === "play" || status === "final") && room.turn === p,
      pending,
      myPending: pending && pending.by === p ? pending : null,
      history: historyOf(p),
      oppHistory: historyOf(opp),
      proposals: moves.filter((m) => m.type === "propose"),
      over: status === "over",
      result: result || null,
      winner: result ? (result.winner === -1 ? null : result.winner) : undefined,
      oppReveal: other.reveal ? { layout: asLayout(other.reveal.layout), salt: other.reveal.salt } : null,
    };
  }

  /**
   * Vérifie, une fois la mine adverse révélée, que l'adversaire n'a pas triché.
   * Retourne { ok, issues: [texte] }.
   */
  async function verify(room, p) {
    const d = derive(room, p);
    if (!d.oppReveal) return { ok: null, issues: [] };
    const issues = [];
    const layout = d.oppReveal.layout;
    const h = await mineHash(layout, d.oppReveal.salt);
    if (h !== d.other.hash) issues.push("La mine révélée ne correspond pas à l'empreinte publiée au début : elle a été modifiée pendant la partie.");
    const v = E.validate(layout);
    if (!v.ok) issues.push("La mine adverse ne respecte pas les règles de placement.");
    const grid = v.grid;
    for (const m of sortedMoves(room)) {
      if (m.by !== p || !m.answer) continue;
      if (m.type === "beam") {
        const t = E.trace(grid, m.q);
        if (t.to !== m.answer.to || t.key !== (m.answer.key || "")) issues.push(`Réponse fausse au rayon ${m.q} : annoncé ${E.COLORS[m.answer.key || ""].name} en ${m.answer.to}, en réalité ${t.color.name} en ${t.to}.`);
      } else if (m.type === "cell") {
        const rc = E.parseCell(m.q);
        const real = E.queryCell(grid, rc.r, rc.c);
        const said = m.answer.color && m.answer.color !== "none" ? m.answer.color : null;
        if (real !== said) issues.push(`Réponse fausse à la question ${m.q}.`);
      } else if (m.type === "propose") {
        const real = E.compare(asLayout(m.layout), layout).correct;
        if (real !== !!m.answer.correct) issues.push("Le résultat d'une proposition a été mal annoncé.");
      }
    }
    return { ok: issues.length === 0, issues };
  }

  /**
   * Client réseau.
   * backend : { init, get, update, push, subscribe, onDisconnectUpdate, onConnected, timestamp }
   * secrets : { get(code, uid), set(code, uid, obj) } — mine et sel, stockés uniquement sur l'appareil.
   */
  function createClient(backend, secrets) {
    let uid = null;
    const answering = new Set();
    const roomPath = (code) => "rooms/" + code;

    async function init() {
      if (!uid) uid = await backend.init();
      return uid;
    }

    function secret(code) {
      return secrets.get(code, uid) || null;
    }
    function saveSecret(code, patch) {
      const cur = secrets.get(code, uid) || { code, uid };
      const next = Object.assign(cur, patch);
      secrets.set(code, uid, next);
      return next;
    }

    async function createRoom(name) {
      await init();
      for (let i = 0; i < 6; i++) {
        const code = newCode();
        if (await backend.get(roomPath(code))) continue;
        const now = backend.timestamp();
        await backend.update({
          [roomPath(code)]: {
            v: 1,
            createdAt: now,
            updatedAt: now,
            status: "waiting",
            players: { p0: { uid, name: String(name).slice(0, 24), online: true } },
          },
        });
        saveSecret(code, { p: 0, name, createdAt: Date.now() });
        return { code, p: 0 };
      }
      throw new Error("Impossible de créer une partie, réessaie.");
    }

    async function joinRoom(code, name) {
      await init();
      code = normalizeCode(code);
      const room = await backend.get(roomPath(code));
      if (!room) throw new Error("Aucune partie avec ce code.");
      const p0 = room.players && room.players.p0;
      const p1 = room.players && room.players.p1;
      if (p0 && p0.uid === uid) {
        saveSecret(code, { p: 0 });
        return { code, p: 0 };
      }
      if (p1 && p1.uid === uid) {
        saveSecret(code, { p: 1 });
        return { code, p: 1 };
      }
      if (p1) throw new Error("Cette partie est déjà complète.");
      const base = roomPath(code);
      await backend.update({
        [base + "/players/p1"]: { uid, name: String(name).slice(0, 24), online: true },
        [base + "/status"]: "placing",
        [base + "/first"]: randomBytes(1)[0] % 2,
        [base + "/updatedAt"]: backend.timestamp(),
      });
      saveSecret(code, { p: 1, name, createdAt: Date.now() });
      return { code, p: 1 };
    }

    /** Publie l'empreinte de la mine (la mine elle-même reste locale). */
    async function commitMine(code, layout) {
      const s = secret(code);
      const salt = hex(randomBytes(16));
      const hash = await mineHash(layout, salt);
      saveSecret(code, { layout, salt });
      const base = roomPath(code) + "/players/p" + s.p;
      await backend.update({
        [base + "/hash"]: hash,
        [base + "/ready"]: true,
        [roomPath(code) + "/updatedAt"]: backend.timestamp(),
      });
    }

    async function pushMove(code, move) {
      const s = secret(code);
      move.by = s.p;
      move.at = backend.timestamp();
      await backend.push(roomPath(code) + "/moves", move);
      await backend.update({ [roomPath(code) + "/updatedAt"]: backend.timestamp() });
    }
    const ask = (code, type, q) => pushMove(code, { type, q });
    const propose = (code, layout) => pushMove(code, { type: "propose", layout });

    async function pass(code) {
      const room = await backend.get(roomPath(code));
      await backend.update({
        [roomPath(code) + "/status"]: "over",
        [roomPath(code) + "/result"]: { winner: room.first, reason: "pass", by: secret(code).p },
        [roomPath(code) + "/updatedAt"]: backend.timestamp(),
      });
    }

    async function abandon(code) {
      const s = secret(code);
      await backend.update({
        [roomPath(code) + "/status"]: "over",
        [roomPath(code) + "/result"]: { winner: 1 - s.p, reason: "abandon", by: s.p },
        [roomPath(code) + "/updatedAt"]: backend.timestamp(),
      });
    }

    /**
     * Travail automatique de l'appareil à chaque mise à jour de la partie :
     * démarrer, répondre aux questions adverses, révéler sa mine à la fin.
     */
    async function process(code, room) {
      if (!room) return;
      const s = secret(code);
      if (!s || s.p == null) return;
      const p = s.p;
      const opp = 1 - p;
      const base = roomPath(code);
      const players = room.players || {};

      // Les deux mines sont prêtes : la partie commence.
      if (room.status === "placing" && players.p0 && players.p0.ready && players.p1 && players.p1.ready) {
        await backend.update({ [base + "/status"]: "play", [base + "/turn"]: room.first, [base + "/updatedAt"]: backend.timestamp() });
        return;
      }

      // Répondre à la question en attente de l'adversaire.
      if ((room.status === "play" || room.status === "final") && s.layout) {
        const m = sortedMoves(room).find((x) => x.by === opp && !x.answer && x.type !== "pass");
        if (m && !answering.has(m.id)) {
          answering.add(m.id);
          const grid = E.buildGrid(s.layout).grid;
          const up = { [base + "/updatedAt"]: backend.timestamp(), [base + "/turn"]: p };
          if (m.type === "beam") {
            const t = E.trace(grid, m.q);
            up[`${base}/moves/${m.id}/answer`] = { to: t.to, key: t.key };
          } else if (m.type === "cell") {
            const rc = E.parseCell(m.q);
            up[`${base}/moves/${m.id}/answer`] = { color: E.queryCell(grid, rc.r, rc.c) || "none" };
          } else if (m.type === "propose") {
            const correct = E.compare(asLayout(m.layout), s.layout).correct;
            up[`${base}/moves/${m.id}/answer`] = { correct };
            if (room.status === "final") {
              up[base + "/status"] = "over";
              up[base + "/result"] = correct ? { winner: -1, reason: "egalite" } : { winner: p, reason: "proposition" };
            } else if (!correct) {
              up[base + "/status"] = "over";
              up[base + "/result"] = { winner: p, reason: "proposition" };
            } else if (opp !== room.first) {
              up[base + "/status"] = "over";
              up[base + "/result"] = { winner: opp, reason: "trouve" };
            } else {
              up[base + "/status"] = "final"; // l'adversaire a commencé et trouvé : dernier tour pour moi
            }
          }
          await backend.update(up);
          return;
        }
      }

      // Fin de partie : je révèle ma mine (une seule fois).
      if (room.status === "over" && s.layout && !(players["p" + p] && players["p" + p].reveal)) {
        await backend.update({ [`${base}/players/p${p}/reveal`]: { layout: s.layout, salt: s.salt } });
      }
    }

    /** Suit une partie en direct ; onRoom(room) est appelé à chaque changement. */
    function watch(code, onRoom) {
      let stopped = false;
      const s = secret(code);
      const presence = s && s.p != null ? `${roomPath(code)}/players/p${s.p}/online` : null;
      const offConnected = presence
        ? backend.onConnected((connected) => {
            if (!connected || stopped) return;
            backend.onDisconnectUpdate(presence, false);
            backend.update({ [presence]: true });
          })
        : () => {};
      const off = backend.subscribe(roomPath(code), async (room) => {
        if (stopped) return;
        onRoom(room);
        try {
          await process(code, room);
        } catch (e) {
          console.warn("Ilakaka en ligne :", e);
        }
      });
      return () => {
        stopped = true;
        off();
        offConnected();
        if (presence) backend.update({ [presence]: false }).catch(() => {});
      };
    }

    return {
      init,
      get uid() {
        return uid;
      },
      secret,
      saveSecret,
      createRoom,
      joinRoom,
      commitMine,
      ask,
      propose,
      pass,
      abandon,
      process,
      watch,
      getRoom: (code) => backend.get(roomPath(code)),
    };
  }

  // ------------------------------------------------------------ Backend Firebase
  const SDK = "13.5.1";
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Impossible de charger " + src + " (pas de connexion ?)"));
      document.head.appendChild(s);
    });
  }

  async function firebaseBackend(config) {
    if (!globalThis.firebase) {
      const base = `https://www.gstatic.com/firebasejs/${SDK}/`;
      await loadScript(base + "firebase-app-compat.js");
      await Promise.all([loadScript(base + "firebase-auth-compat.js"), loadScript(base + "firebase-database-compat.js")]);
    }
    const fb = globalThis.firebase;
    const app = fb.apps.length ? fb.app() : fb.initializeApp(config);
    const auth = app.auth();
    const db = app.database();
    return {
      async init() {
        await new Promise((resolve) => {
          const off = auth.onAuthStateChanged(() => {
            off();
            resolve();
          });
        });
        if (!auth.currentUser) await auth.signInAnonymously();
        return auth.currentUser.uid;
      },
      async get(path) {
        return (await db.ref(path).once("value")).val();
      },
      update(obj) {
        return db.ref().update(obj);
      },
      async push(path, value) {
        const ref = db.ref(path).push();
        await ref.set(value);
        return ref.key;
      },
      subscribe(path, cb) {
        const ref = db.ref(path);
        const h = (snap) => cb(snap.val());
        ref.on("value", h);
        return () => ref.off("value", h);
      },
      onDisconnectUpdate(path, value) {
        const i = path.lastIndexOf("/");
        db.ref(path.slice(0, i)).onDisconnect().update({ [path.slice(i + 1)]: value });
      },
      onConnected(cb) {
        const ref = db.ref(".info/connected");
        const h = (snap) => cb(!!snap.val());
        ref.on("value", h);
        return () => ref.off("value", h);
      },
      timestamp() {
        return fb.database.ServerValue.TIMESTAMP;
      },
    };
  }

  // ------------------------------------------------------------ Secrets locaux
  // Une clé localStorage par partie : deux onglets ne peuvent pas s'écraser.
  const SECRET_PREFIX = "ilakaka-net-v1:";
  const OLD_PREFIX = "orapa-net-v1:"; // ancien nom du jeu
  let migrated = false;
  const localSecrets = {
    store() {
      const ls = globalThis.localStorage;
      if (!migrated && ls) {
        migrated = true;
        for (let i = ls.length - 1; i >= 0; i--) {
          const k = ls.key(i);
          if (k && k.startsWith(OLD_PREFIX)) {
            ls.setItem(SECRET_PREFIX + k.slice(OLD_PREFIX.length), ls.getItem(k));
            ls.removeItem(k);
          }
        }
      }
      return ls;
    },
    all() {
      const out = {};
      const ls = this.store();
      for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i);
        if (!k || !k.startsWith(SECRET_PREFIX)) continue;
        try {
          out[k.slice(SECRET_PREFIX.length)] = JSON.parse(ls.getItem(k));
        } catch (e) {
          /* entrée illisible ignorée */
        }
      }
      return out;
    },
    get(code, uid) {
      try {
        return JSON.parse(this.store().getItem(SECRET_PREFIX + code + ":" + uid)) || null;
      } catch (e) {
        return null;
      }
    },
    set(code, uid, obj) {
      this.store().setItem(SECRET_PREFIX + code + ":" + uid, JSON.stringify(obj));
    },
    list(uid) {
      return Object.values(this.all()).filter((s) => s && s.uid === uid);
    },
    remove(code, uid) {
      this.store().removeItem(SECRET_PREFIX + code + ":" + uid);
    },
  };

  return { createClient, firebaseBackend, localSecrets, derive, verify, mineHash, normalizeCode, asLayout, CODE_LENGTH };
});
