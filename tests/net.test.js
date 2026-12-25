// Tests du protocole « duo en ligne » avec un faux backend en mémoire.
// Lancer :  node tests/net.test.js
const E = require("../js/engine.js");
const N = require("../js/net.js");
const F = require("./fake-backend.js");

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log("  ✓ " + name);
  else {
    failures++;
    console.log("  ✗ " + name + (detail ? "  → " + detail : ""));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await sleep(5);
  }
  throw new Error("Délai dépassé : " + label);
}

/** Crée deux joueurs connectés à la même partie, mines placées. */
async function setup(seed) {
  const hub = F.createMemoryHub();
  const players = ["Alice", "Bob"].map((name, i) => {
    const client = N.createClient(F.createBackend(hub, "uid" + i + seed), F.memorySecrets());
    return { name, client, room: null };
  });
  const [A, B] = players;
  const { code } = await A.client.createRoom("Alice");
  await B.client.joinRoom(code, "Bob");
  players.forEach((pl) => (pl.stop = pl.client.watch(code, (room) => (pl.room = room))));
  const rand = E.rng(seed);
  A.layout = E.randomLayout(rand);
  B.layout = E.randomLayout(rand);
  await A.client.commitMine(code, A.layout);
  await B.client.commitMine(code, B.layout);
  await until(() => A.room && A.room.status === "play", "début de partie");
  const first = A.room.first;
  return { hub, code, A, B, first, byIndex: [A, B] };
}

async function ask(game, idx, type, q) {
  const pl = game.byIndex[idx];
  const before = N.derive(pl.room, idx).history.length;
  await pl.client.ask(game.code, type, q);
  await until(() => N.derive(pl.room, idx).history.length === before + 1, "réponse à " + q);
  return N.derive(pl.room, idx).history[before];
}

async function propose(game, idx, layout) {
  const pl = game.byIndex[idx];
  const answered = () => N.derive(pl.room, idx).proposals.filter((m) => m.by === idx && m.answer).length;
  const before = answered();
  await pl.client.propose(game.code, layout);
  await until(() => answered() === before + 1, "réponse à la proposition");
  await sleep(20);
  return N.derive(pl.room, idx);
}

(async () => {
  console.log("Création et connexion");
  const g = await setup(1);
  check("code de 6 caractères", g.code.length === 6, g.code);
  check("partie démarrée, premier joueur tiré au sort", g.A.room.status === "play" && (g.first === 0 || g.first === 1));
  check("aucune mine n'est envoyée au serveur", !JSON.stringify(g.hub.read()).includes(JSON.stringify(g.A.layout)));
  const third = N.createClient(F.createBackend(g.hub, "intrus"), F.memorySecrets());
  let full = null;
  try {
    await third.joinRoom(g.code, "Intrus");
  } catch (e) {
    full = e.message;
  }
  check("partie complète refusée à un 3e joueur", /complète/.test(full || ""), full);
  let missing = null;
  try {
    await third.joinRoom("ZZZZZZ", "Intrus");
  } catch (e) {
    missing = e.message;
  }
  check("code inconnu refusé", /Aucune partie/.test(missing || ""), missing);

  console.log("Questions et tours");
  const f = g.first;
  const o = 1 - f;
  const h1 = await ask(g, f, "beam", "15");
  const truth = E.trace(E.buildGrid(g.byIndex[o].layout).grid, "15");
  check("réponse au rayon calculée par l'appareil adverse", h1.to === truth.to && h1.key === truth.key, JSON.stringify(h1));
  check("le tour passe à l'adversaire", g.A.room.turn === o);
  const h2 = await ask(g, o, "cell", "E4");
  const real = E.queryCell(E.buildGrid(g.byIndex[f].layout).grid, 4, 3);
  check("question de case", h2.color === real, JSON.stringify(h2));
  check("le tour revient", g.A.room.turn === f);

  console.log("Fin : le second joueur trouve → il gagne");
  await ask(g, f, "beam", "A");
  const d = await propose(g, o, g.byIndex[f].layout);
  check("victoire immédiate du second joueur", d.over && d.winner === o, JSON.stringify(d.result));
  await until(() => N.derive(g.A.room, 0).oppReveal && N.derive(g.B.room, 1).oppReveal, "révélation des mines");
  const vA = await N.verify(g.A.room, 0);
  const vB = await N.verify(g.B.room, 1);
  check("vérification : aucune triche", vA.ok && vB.ok, JSON.stringify([vA, vB]));

  console.log("Fin : le premier joueur trouve → dernier tour → égalité");
  const g2 = await setup(2);
  const f2 = g2.first;
  const o2 = 1 - f2;
  let d2 = await propose(g2, f2, g2.byIndex[o2].layout);
  check("statut « dernier tour »", d2.status === "final" && g2.A.room.turn === o2, d2.status);
  d2 = await propose(g2, o2, g2.byIndex[f2].layout);
  check("égalité", d2.over && d2.winner === null, JSON.stringify(d2.result));

  console.log("Fin : dernier tour raté → le premier joueur gagne");
  const g3 = await setup(3);
  await propose(g3, g3.first, g3.byIndex[1 - g3.first].layout);
  const wrong = E.randomLayout(E.rng(99));
  const d3 = await propose(g3, 1 - g3.first, wrong);
  check("victoire du premier joueur", d3.over && d3.winner === g3.first, JSON.stringify(d3.result));

  console.log("Fin : proposition fausse → défaite immédiate");
  const g4 = await setup(4);
  const d4 = await propose(g4, g4.first, wrong);
  check("le proposeur perd", d4.over && d4.winner === 1 - g4.first, JSON.stringify(d4.result));

  console.log("Abandon");
  const g5 = await setup(5);
  await g5.A.client.abandon(g5.code);
  await until(() => g5.B.room.status === "over", "abandon");
  check("l'adversaire gagne par abandon", g5.B.room.result.winner === 1 && g5.B.room.result.reason === "abandon");

  console.log("Détection de triche");
  const g6 = await setup(6);
  const f6 = g6.first;
  await ask(g6, f6, "beam", "1");
  await ask(g6, 1 - f6, "beam", "2");
  await ask(g6, f6, "beam", "3");
  await g6.byIndex[f6].client.abandon(g6.code);
  await until(() => N.derive(g6.A.room, 0).oppReveal && N.derive(g6.B.room, 1).oppReveal, "révélation");
  // L'adversaire de f6 falsifie une réponse a posteriori, puis la mine révélée.
  const db = g6.hub.read();
  const moves = db.rooms[g6.code].moves;
  const id = Object.keys(moves).find((k) => moves[k].by === f6);
  moves[id].answer = { to: moves[id].answer.to === "1" ? "2" : "1", key: "BJRW" };
  const v6 = await N.verify(db.rooms[g6.code], f6);
  check("réponse falsifiée détectée", v6.ok === false && v6.issues.some((t) => /Réponse fausse/.test(t)), JSON.stringify(v6));
  db.rooms[g6.code].players["p" + (1 - f6)].reveal.layout = E.randomLayout(E.rng(7));
  const v7 = await N.verify(db.rooms[g6.code], f6);
  check("mine modifiée détectée (empreinte)", v7.issues.some((t) => /empreinte/.test(t)), JSON.stringify(v7.issues));

  console.log("Reprise : un joueur qui revient retrouve sa place");
  const again = await g.A.client.joinRoom(g.code, "Alice");
  check("même place après reconnexion", again.p === 0);

  [g, g2, g3, g4, g5, g6].forEach((x) => x.byIndex.forEach((p) => p.stop()));
  console.log(failures ? `\n${failures} échec(s)` : "\nTous les tests passent.");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
