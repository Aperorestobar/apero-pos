// Agente de impresión de Apero POS: toma los tickets de la nube y los manda a las impresoras.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, connectAuthEmulator } from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDocs, onSnapshot, query, runTransaction, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { armarTicket, enviarAImpresora } from './escpos.js';

const SEIS_HORAS = 6 * 3600 * 1000;
const MAX_INTENTOS = 10;
const log = (...a) => console.log(new Date().toLocaleTimeString('es-CL', { hour12: false }), ...a);
const salir = (m) => { console.error(m); process.exit(1); };

let C;
try {
  C = JSON.parse(readFileSync(process.env.APERO_CONFIG || new URL('./config.json', import.meta.url), 'utf8').replace(/^\ufeff/, ''));
} catch (e) {
  salir(`No se pudo leer config.json (${e.message}). Copia config.example.json como config.json y complétalo.`);
}

const app = initializeApp(C.firebase);
const db = getFirestore(app), auth = getAuth(app);
if (C.emulador) { // solo para pruebas automáticas
  connectFirestoreEmulator(db, '127.0.0.1', C.emulador.firestore);
  connectAuthEmulator(auth, `http://127.0.0.1:${C.emulador.auth}`, { disableWarnings: true });
}
try {
  await signInWithEmailAndPassword(auth, C.correo, C.contrasena);
} catch (e) {
  salir(`No se pudo iniciar sesión: ${/network/.test(e.code) ? 'no hay internet' : 'revisa el correo y la contraseña en config.json'} (${e.code})`);
}

let general = {};
const ipDe = (destino) => {
  const ips = { ...general.impresoras };
  for (const [k, v] of Object.entries(C.impresoras || {})) if (v) ips[k] = v;
  return ips[destino] || (destino === 'caja' ? ips.bar : '') || '';
};
const ref = (id) => doc(db, 'impresiones', id);

// Reserva el ticket para que no se imprima dos veces aunque haya dos agentes abiertos.
const reservar = (id, estado) => runTransaction(db, async (tx) => {
  const s = await tx.get(ref(id));
  if (!s.exists() || s.data().impresa !== estado) return null;
  tx.update(ref(id), { impresa: 'imprimiendo', reservadaEn: Date.now() });
  return s.data();
});

const reintentos = new Map();
function programar(id, intentos) {
  clearTimeout(reintentos.get(id));
  const espera = Math.min(5000 * 2 ** (intentos - 1), 300000);
  reintentos.set(id, setTimeout(() => { reintentos.delete(id); encolar(id, 'error'); }, espera));
  return espera;
}

// Los tickets salen de a uno, en el orden en que se crearon.
let cola = Promise.resolve();
const enCola = new Set();
function encolar(id, estado) {
  if (enCola.has(id)) return;
  enCola.add(id);
  cola = cola.then(() => imprimir(id, estado)).catch((e) => {
    log('Error con el ticket', id, e.message);
    setTimeout(() => encolar(id, estado), 10000); // falla de la nube: se vuelve a intentar
  }).finally(() => enCola.delete(id));
}

async function imprimir(id, estado) {
  const t = await reservar(id, estado);
  if (!t) return;
  if (Date.now() - Math.max(t.creada, t.pedidaEn || 0) > SEIS_HORAS) {
    await updateDoc(ref(id), { impresa: 'error', error: 'Venció: tiene más de 6 horas. Usa Reimprimir si aún lo necesitas.', intentos: MAX_INTENTOS });
    return;
  }
  try {
    const ip = ipDe(t.destino);
    if (!ip) throw new Error(`No hay una IP configurada para la impresora de ${t.destino}. Agrégala en Administración > Configuración.`);
    await enviarAImpresora(ip, armarTicket(t.lineas, general.anchoTicket || 42), C.puerto || 9100);
  } catch (e) {
    const intentos = (t.intentos || 0) + 1;
    await updateDoc(ref(id), { impresa: 'error', error: e.message, intentos });
    if (intentos < MAX_INTENTOS) log(`✗ ${t.destino} · ${t.titulo}: ${e.message}. Reintento ${intentos} en ${programar(id, intentos) / 1000} s`);
    else log(`✗ ${t.destino} · ${t.titulo}: ${e.message}. No se reintenta más.`);
    return;
  }
  log(`✓ ${t.destino} · ${t.titulo}`);
  await updateDoc(ref(id), { impresa: true, impresaEn: Date.now(), error: null });
}

// Al arrancar: lo que quedó a medias vuelve a la cola, y se retoman los errores recientes.
await new Promise((ok, mal) => {
  onSnapshot(doc(db, 'config', 'general'), (s) => { general = s.data() || {}; ok(); }, mal);
}).catch((e) => salir(`No se pudo leer la configuración: ${e.message}`));
const medias = await getDocs(query(collection(db, 'impresiones'), where('impresa', '==', 'imprimiendo')));
for (const d of medias.docs) await updateDoc(d.ref, { impresa: false });
const fallidas = await getDocs(query(collection(db, 'impresiones'), where('impresa', '==', 'error')));
for (const d of fallidas.docs) {
  const t = d.data();
  if ((t.intentos || 0) < MAX_INTENTOS && Date.now() - Math.max(t.creada, t.pedidaEn || 0) < SEIS_HORAS) programar(d.id, 1);
}

const latido = () => setDoc(doc(db, 'config', 'agente'), { visto: Date.now(), equipo: C.nombreEquipo || os.hostname() }).catch((e) => log('Sin conexión con la nube:', e.message));
latido();
setInterval(latido, 30000);

onSnapshot(query(collection(db, 'impresiones'), where('impresa', '==', false)), (s) => {
  s.docChanges().filter((c) => c.type !== 'removed').map((c) => c.doc).sort((a, b) => a.data().creada - b.data().creada).forEach((d) => encolar(d.id, false));
}, (e) => salir(`Se perdió la conexión con la nube: ${e.message}`)); // iniciar-agente.bat lo reinicia

log('Agente de impresión conectado. Deja esta ventana abierta.');
