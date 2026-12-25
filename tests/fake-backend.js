/*
 * Faux backend pour tester le mode en ligne sans Firebase.
 *  - Node : base en mémoire partagée entre plusieurs clients (createMemoryHub).
 *  - Navigateur : base dans localStorage, partagée entre onglets via BroadcastChannel
 *    (injecté par les tests Playwright ; jamais chargé par le site).
 */
(function (root) {
  "use strict";

  function getAt(obj, path) {
    let cur = obj;
    for (const k of path.split("/").filter(Boolean)) {
      if (cur == null || typeof cur !== "object") return null;
      cur = cur[k];
    }
    return cur === undefined ? null : cur;
  }
  function setAt(obj, path, val) {
    const keys = path.split("/").filter(Boolean);
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (cur[keys[i]] == null || typeof cur[keys[i]] !== "object") cur[keys[i]] = {};
      cur = cur[keys[i]];
    }
    const last = keys[keys.length - 1];
    if (val === null || val === undefined) delete cur[last];
    else cur[last] = JSON.parse(JSON.stringify(val));
  }

  function createMemoryHub() {
    let data = {};
    const listeners = new Set();
    return {
      read: () => data,
      write(d) {
        data = d;
        listeners.forEach((l) => setTimeout(l, 0));
      },
      listen(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
  }

  function createBrowserHub() {
    const KEY = "ilakaka-fake-db";
    const bc = new BroadcastChannel("ilakaka-fake-db");
    const listeners = new Set();
    bc.onmessage = () => listeners.forEach((l) => l());
    return {
      read: () => JSON.parse(localStorage.getItem(KEY) || "{}"),
      write(d) {
        localStorage.setItem(KEY, JSON.stringify(d));
        bc.postMessage("change");
        listeners.forEach((l) => setTimeout(l, 0));
      },
      listen(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
  }

  let counter = 0;
  function createBackend(hub, uid) {
    return {
      async init() {
        return uid;
      },
      async get(path) {
        const v = getAt(hub.read(), path);
        return v == null ? null : JSON.parse(JSON.stringify(v));
      },
      async update(obj) {
        const d = hub.read();
        for (const [path, val] of Object.entries(obj)) setAt(d, path, val);
        hub.write(d);
      },
      async push(path, value) {
        const key = Date.now().toString(36).padStart(9, "0") + String(counter++).padStart(4, "0") + uid.slice(0, 3);
        await this.update({ [path + "/" + key]: value });
        return key;
      },
      subscribe(path, cb) {
        let last;
        const check = () => {
          const v = JSON.stringify(getAt(hub.read(), path));
          if (v !== last) {
            last = v;
            cb(JSON.parse(v));
          }
        };
        const off = hub.listen(check);
        setTimeout(check, 0);
        return off;
      },
      onDisconnectUpdate() {},
      onConnected(cb) {
        setTimeout(() => cb(true), 0);
        return () => {};
      },
      timestamp() {
        return Date.now();
      },
    };
  }

  function memorySecrets() {
    const m = {};
    return {
      get: (code, uid) => m[code + ":" + uid] || null,
      set: (code, uid, obj) => (m[code + ":" + uid] = obj),
    };
  }

  const api = { createMemoryHub, createBrowserHub, createBackend, memorySecrets };
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    root.IlakakaFakeNet = api;
    // Activé par les tests : le site utilise ce backend au lieu de Firebase.
    root.ILAKAKA_NET_BACKEND_FACTORY = function () {
      let uid = sessionStorage.getItem("fake-uid");
      if (!uid) sessionStorage.setItem("fake-uid", (uid = "u" + Math.random().toString(36).slice(2, 10)));
      return createBackend(createBrowserHub(), uid);
    };
  }
})(typeof self !== "undefined" ? self : this);
