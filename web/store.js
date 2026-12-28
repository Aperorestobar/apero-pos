// Capa de datos de Apero POS.
// LocalStore (demo) y FirebaseStore (nube) tienen exactamente la misma interfaz:
//   init(), user, login(), logout(), subscribe(), query(), get(), set(), add(), update(), remove(), mutate()
//
// Valores especiales para update() y mutate():
//   DEL       borra el campo (deleteField de Firestore)
//   inc(n)    suma n al campo (increment de Firestore)
// En mutate() la función puede devolver además $crear: [[coleccion, id, datos], ...] para crear
// documentos en la misma operación: o se guarda todo, o no se guarda nada.

export const DEL = Object.freeze({ __op: 'del' });
export const inc = (n) => Object.freeze({ __op: 'inc', n });

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(b, (x) => ABC[x % ABC.length]).join('');
}

// Error con un mensaje pensado para mostrarse al usuario (no es una falla de conexión).
export class Aviso extends Error {}

const copia = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const listaWheres = (w) => (!w?.length ? [] : Array.isArray(w[0]) ? w : [w]);

function aplicar(doc, cambios) {
  for (const [ruta, valor] of Object.entries(cambios)) {
    if (valor === undefined) continue;
    const partes = ruta.split('.');
    const ultimo = partes.pop();
    let o = doc;
    for (const p of partes) {
      if (typeof o[p] !== 'object' || o[p] === null) o[p] = {};
      o = o[p];
    }
    if (valor?.__op === 'del') delete o[ultimo];
    else if (valor?.__op === 'inc') o[ultimo] = (Number(o[ultimo]) || 0) + valor.n;
    else o[ultimo] = copia(valor);
  }
  return doc;
}

function cumple(doc, wheres) {
  return wheres.every(([campo, op, v]) => {
    const x = campo.split('.').reduce((o, k) => o?.[k], doc);
    if (x === undefined) return false;
    if (op === '==') return x === v;
    if (typeof x !== typeof v) return false;
    if (op === '>=') return x >= v;
    if (op === '<') return x < v;
    throw new Error('Operador no soportado: ' + op);
  });
}

// ───────────────────────────── Modo demo ─────────────────────────────
export class LocalStore {
  constructor({ clave = 'apero-pos-demo', onError = console.error } = {}) {
    this.modo = 'demo';
    this.clave = clave;
    this.onError = onError;
    this.user = { uid: 'demo' };
    this.enLinea = true;
    this.db = {};
    this.subs = new Set();
    this.enMemoria = false;
    this.lote = 0;
  }

  async init() {
    this._leer();
    addEventListener('storage', (e) => {
      if (e.key !== this.clave && e.key !== null) return;
      this._leer();
      for (const s of this.subs) this._emitir(s);
    });
  }
  async login() {}
  async logout() {}

  _leer() {
    if (this.enMemoria) return;
    try {
      this.db = JSON.parse(localStorage.getItem(this.clave) || '{}');
    } catch {
      this.enMemoria = true;
    }
  }
  _guardar() {
    if (this.enMemoria || this.lote) return;
    try {
      localStorage.setItem(this.clave, JSON.stringify(this.db));
    } catch {
      this.enMemoria = true; // sin espacio o bloqueado: se sigue en memoria
    }
  }
  _lista(col, wheres) {
    const datos = this.db[col] || {};
    return Object.entries(datos).filter(([, d]) => cumple(d, wheres)).map(([id, d]) => ({ ...copia(d), id }));
  }
  _emitir(s) {
    s.cb(this._lista(s.col, s.wheres), { deCache: false });
  }
  _avisar(cols) {
    if (this.lote) return;
    for (const s of [...this.subs]) if (cols.includes(s.col)) this._emitir(s);
  }
  _escribir(cols, fn) {
    if (!this.lote) this._leer(); // toma lo último que haya escrito otra pestaña
    fn();
    this._guardar();
    this._avisar(cols);
  }

  // Agrupa muchas escrituras (datos de ejemplo) en un solo guardado.
  async enLote(fn) {
    this._leer();
    this.lote++;
    try { await fn(); } finally { this.lote--; }
    this._guardar();
    for (const s of [...this.subs]) this._emitir(s);
  }

  subscribe(col, cb, where) {
    const s = { col, cb, wheres: listaWheres(where) };
    this.subs.add(s);
    this._emitir(s);
    return () => this.subs.delete(s);
  }
  async query(col, wheres) {
    this._leer();
    return this._lista(col, listaWheres(wheres));
  }
  async get(col, id) {
    this._leer();
    const d = this.db[col]?.[id];
    return d ? { ...copia(d), id } : null;
  }
  set(col, id, datos) {
    this._escribir([col], () => { (this.db[col] ||= {})[id] = copia(datos); });
  }
  add(col, datos) {
    const id = newId();
    this.set(col, id, datos);
    return id;
  }
  update(col, id, cambios) {
    if (!this.db[col]?.[id]) return this.onError(new Error(`No existe ${col}/${id}`));
    this._escribir([col], () => { if (this.db[col]?.[id]) aplicar(this.db[col][id], cambios); });
  }
  remove(col, id) {
    this._escribir([col], () => { delete this.db[col]?.[id]; });
  }
  async mutate(col, id, fn) {
    this._leer();
    const d = this.db[col]?.[id];
    const r = fn(d ? { ...copia(d), id } : null);
    if (!r) return false;
    const { $crear = [], ...cambios } = r;
    this._escribir([col, ...$crear.map((c) => c[0])], () => {
      aplicar(this.db[col][id], cambios);
      for (const [c, i, datos] of $crear) (this.db[c] ||= {})[i] = copia(datos);
    });
    return true;
  }

  reiniciar() {
    this.db = {};
    try { localStorage.removeItem(this.clave); } catch { /* en memoria */ }
  }
}

// ───────────────────────────── Firebase ─────────────────────────────
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const ESPERA_NUBE = 5000; // ms antes de seguir trabajando con los datos del equipo

const conLimite = (promesa, ms) => new Promise((ok, mal) => {
  const t = setTimeout(() => mal(Object.assign(new Error('Sin respuesta de la nube'), { code: 'unavailable' })), ms);
  promesa.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); mal(e); });
});
const esFallaDeRed = (e) => /unavailable|deadline-exceeded|offline/.test(`${e?.code} ${e?.message}`);

export class FirebaseStore {
  constructor(config, { onError = console.error, onUser = () => {}, onLinea = () => {} } = {}) {
    this.modo = 'firebase';
    this.config = config;
    this.onError = onError;
    this.onUser = onUser;
    this.onLinea = onLinea;
    this.user = null;
    this.enLinea = navigator.onLine;
    this.sinNubeHasta = 0;
  }

  async init() {
    const [app, fs, au] = await Promise.all([
      import(SDK + 'firebase-app.js'), import(SDK + 'firebase-firestore.js'), import(SDK + 'firebase-auth.js'),
    ]);
    this.fs = fs;
    this.au = au;
    const { emulador, ...config } = this.config;
    const a = app.initializeApp(config);
    this.db = fs.initializeFirestore(a, {
      localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
      ignoreUndefinedProperties: true,
    });
    this.auth = au.getAuth(a);
    if (emulador) { // solo para pruebas automáticas
      fs.connectFirestoreEmulator(this.db, '127.0.0.1', emulador.firestore);
      au.connectAuthEmulator(this.auth, `http://127.0.0.1:${emulador.auth}`, { disableWarnings: true });
    }
    await au.setPersistence(this.auth, au.browserLocalPersistence);
    const linea = () => { this.enLinea = navigator.onLine; this.sinNubeHasta = 0; this.onLinea(this.enLinea); };
    addEventListener('online', linea);
    addEventListener('offline', linea);
    await new Promise((listo) => {
      au.onAuthStateChanged(this.auth, (u) => {
        this.user = u;
        listo();
        this.onUser(u);
      });
    });
  }
  async login(email, pass) {
    await this.au.signInWithEmailAndPassword(this.auth, email, pass);
  }
  async logout() {
    await this.au.signOut(this.auth);
  }

  _doc(col, id) { return this.fs.doc(this.db, col, id); }
  _q(col, wheres) {
    return this.fs.query(this.fs.collection(this.db, col), ...listaWheres(wheres).map((w) => this.fs.where(...w)));
  }
  _ops(cambios) {
    const r = {};
    for (const [k, v] of Object.entries(cambios)) {
      if (v === undefined) continue;
      r[k] = v?.__op === 'del' ? this.fs.deleteField() : v?.__op === 'inc' ? this.fs.increment(v.n) : v;
    }
    return r;
  }
  _sinNube() { return !navigator.onLine || Date.now() < this.sinNubeHasta; }
  _marcarSinNube() { this.sinNubeHasta = Date.now() + 30000; }

  subscribe(col, cb, where) {
    return this.fs.onSnapshot(this._q(col, where), { includeMetadataChanges: true },
      (s) => cb(s.docs.map((d) => ({ ...d.data(), id: d.id })), { deCache: s.metadata.fromCache }),
      (e) => this.onError(e));
  }
  // El arreglo que devuelve trae .deCache = true si no se pudo consultar la nube.
  async query(col, wheres) {
    const q = this._q(col, wheres);
    let s;
    if (!this._sinNube()) {
      try { s = await conLimite(this.fs.getDocs(q), 12000); } catch (e) { if (!esFallaDeRed(e)) throw e; }
    }
    s ||= await this.fs.getDocsFromCache(q);
    const lista = s.docs.map((d) => ({ ...d.data(), id: d.id }));
    lista.deCache = s.metadata.fromCache;
    return lista;
  }
  async get(col, id) {
    const s = await this.fs.getDoc(this._doc(col, id));
    return s.exists() ? { ...s.data(), id } : null;
  }
  // Las escrituras no se esperan: se ven al instante y suben cuando hay conexión.
  set(col, id, datos) {
    this.fs.setDoc(this._doc(col, id), datos).catch((e) => this.onError(e));
  }
  add(col, datos) {
    const id = newId();
    this.set(col, id, datos);
    return id;
  }
  update(col, id, cambios) {
    this.fs.updateDoc(this._doc(col, id), this._ops(cambios)).catch((e) => this.onError(e));
  }
  remove(col, id) {
    this.fs.deleteDoc(this._doc(col, id)).catch((e) => this.onError(e));
  }

  // Para lo que no se puede hacer dos veces (enviar comanda, cobrar, cerrar turno).
  // Con internet usa una transacción: si dos equipos lo hacen a la vez, gana uno solo.
  // Sin internet trabaja con la copia del equipo y sube el resultado después.
  async mutate(col, id, fn) {
    const ref = this._doc(col, id);
    if (!this._sinNube()) {
      let vencida = false;
      try {
        return await conLimite(this.fs.runTransaction(this.db, async (tx) => {
          const s = await tx.get(ref);
          if (vencida) throw new Aviso('Operación vencida');
          const r = fn(s.exists() ? { ...s.data(), id } : null);
          if (!r) return false;
          const { $crear = [], ...cambios } = r;
          tx.update(ref, this._ops(cambios));
          for (const [c, i, datos] of $crear) tx.set(this._doc(c, i), datos);
          return true;
        }), ESPERA_NUBE);
      } catch (e) {
        vencida = true;
        if (!esFallaDeRed(e)) throw e;
        this._marcarSinNube();
      }
    }
    const s = await this.fs.getDocFromCache(ref);
    const r = fn(s.exists() ? { ...s.data(), id } : null);
    if (!r) return false;
    const { $crear = [], ...cambios } = r;
    const lote = this.fs.writeBatch(this.db);
    lote.update(ref, this._ops(cambios));
    for (const [c, i, datos] of $crear) lote.set(this._doc(c, i), datos);
    lote.commit().catch((e) => this.onError(e));
    return true;
  }
  async enLote(fn) { await fn(); }
}
