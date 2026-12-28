// Prueba de punta a punta sobre la demo. Uso: npm install && npm test
// Usa el Edge o Chrome instalado. Con CHROME_PATH se puede indicar otro navegador.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const aqui = dirname(fileURLToPath(import.meta.url));
const WEB = process.env.APERO_WEB || join(aqui, '../web'), CAP = process.env.APERO_CAP || join(aqui, 'capturas');
mkdirSync(CAP, { recursive: true });
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const servidor = createServer((q, r) => {
  const f = join(WEB, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
  try { statSync(f); r.setHeader('content-type', TIPOS[extname(f)] || 'text/plain'); r.end(readFileSync(f)); } catch { r.statusCode = 404; r.end(); }
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const URL_APP = `http://127.0.0.1:${servidor.address().port}/`;
const nav = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.CHANNEL || 'msedge' });

const num = (t) => Number(t.replace(/[^\d-]/g, ''));
let fallas = 0;

async function recorrido(nombre, { ancho, alto, tema }) {
  if (process.env.SOLO && process.env.SOLO !== nombre) return;
  const ctx = await nav.newContext({ viewport: { width: ancho, height: alto }, colorScheme: tema, locale: 'es-CL', timezoneId: 'America/Santiago', hasTouch: ancho < 500, acceptDownloads: true });
  const p = await ctx.newPage(), consola = [];
  p.setDefaultTimeout(5000);
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consola.push(m.text()); });
  p.on('pageerror', (e) => consola.push('EXCEPCIÓN ' + e.message));
  let n = 0;
  const foto = async (que) => {
    const sobra = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await p.screenshot({ path: join(CAP, `${nombre}-${String(++n).padStart(2, '0')}-${que}.png`), fullPage: !(await p.locator('.velo').count()) });
    assert.ok(sobra <= 0, `${que}: la página se sale ${sobra}px del ancho`);
  };
  const paso = async (titulo, fn) => {
    try { await fn(); console.log(`  ✓ ${titulo}`); } catch (e) {
      fallas++; console.log(`  ✗ ${titulo}\n    ${e.message.split('\n').slice(0, 6).join('\n    ')}`);
      await p.screenshot({ path: join(CAP, `FALLA-${nombre}-${++n}.png`) });
    }
  };
  const boton = (t, r = p.locator('.contenido, #modal')) => r.getByRole('button', { name: t, exact: true });
  const pin = async (x) => { for (const d of x) await p.locator(`[data-act=pin][data-k="${d}"]`).click(); };
  const abrirMenu = async () => { if (!(await p.locator('#menu').evaluate((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().right > 10))) await p.locator('[data-act=menuBoton]').click(); };
  const menu = async (g, o) => {
    await abrirMenu();
    if (!o) return p.locator('#menu .mi', { hasText: g }).first().click();
    const b = p.locator('#menu [data-g]', { hasText: new RegExp('^' + g + '$') });
    if (await b.getAttribute('aria-expanded') !== 'true') await b.click();
    await p.locator('#menu .sub button', { hasText: o }).first().click();
  };
  const grupos = async () => (await p.locator('#menu [data-g]').allTextContents()).slice(1);
  const ir = (t) => ({ Mesas: () => menu('Inicio'), 'Impresión': () => menu('Operaciones', 'Impresión'), Caja: () => menu('Caja', 'Turno actual'), Reportes: () => menu('Reportes', 'Indicadores'), 'Administración': () => menu('Productos', 'Carta') })[t]();
  const entrar = async (x) => { if (await p.locator('[data-act=salir]').count()) await p.locator('[data-act=salir]').click(); await pin(x); await p.locator('.barra').waitFor(); };
  const tab = async (t) => { const b = p.locator(`.pestanas [data-t=${t}]`); if (await b.isVisible()) await b.click(); };
  const agregar = async (q) => { await tab('carta'); await p.locator('#buscar').fill(q); await p.locator('.prod').first().click(); await p.locator('#buscar').fill(''); };
  const total = async () => num(await p.locator('.sumas .total span').last().textContent());
  const datos = () => p.evaluate(() => JSON.parse(localStorage.getItem('apero-pos-demo')));
  const aviso = (t) => p.locator('#toast div', { hasText: t }).first().waitFor();

  console.log(`\n${nombre} (${ancho} px, ${tema === 'dark' ? 'modo oscuro' : 'modo claro'})`);
  await paso('la capa de datos aplica rutas con punto, inc y DEL', async () => {
    await p.goto(URL_APP);
    const r = await p.evaluate(async () => {
      const { LocalStore, DEL, inc } = await import('./store.js');
      const s = new LocalStore({ clave: 'prueba' }); await s.init();
      s.set('c', '1', { items: { a: { cant: 1, nota: 'x' }, b: 2 } });
      s.update('c', '1', { 'items.a.cant': inc(2), 'items.a.nota': DEL, 'items.b': DEL });
      const d = await s.get('c', '1'); s.reiniciar(); return d;
    });
    assert.deepEqual(r, { id: '1', items: { a: { cant: 3 } } });
  });
  await paso('PIN equivocado muestra el error y no entra', async () => {
    await p.locator('.teclado').waitFor(); await foto('pin');
    await pin('9999'); await p.getByText('PIN incorrecto').waitFor(); assert.equal(await p.locator('.barra').count(), 0);
  });
  await paso('el administrador entra y ve todas las secciones', async () => {
    await entrar('1234');
    assert.deepEqual(await grupos(), ['Operaciones', 'Caja', 'Reportes', 'Productos', 'Personas', 'Configuración']);
    await abrirMenu(); await foto('menu'); await menu('Reportes', 'Indicadores'); await menu('Inicio');
    await foto('mesas'); await p.reload(); await p.locator('.barra').waitFor();
  });
  await paso('abre una mesa, agrega productos y una nota, y envía la comanda', async () => {
    await p.locator('.mesa[data-n="1"]').first().click();
    await agregar('chorri'); await agregar('chorri'); await agregar('schop'); await foto('carta');
    await tab('ticket');
    assert.equal(await total(), 14900 * 2 + 4500);
    assert.ok(await p.locator('[data-act=cobrar]').isDisabled(), 'no debe poder cobrar con productos sin enviar');
    await p.locator('.linea', { hasText: 'Chorrillana' }).locator('[data-act=nota]').click();
    await boton('Sin cebolla').click(); await foto('nota'); await boton('Guardar nota').click();
    await p.locator('[data-act=enviar]').click(); await aviso('Comanda enviada');
    const im = Object.values((await datos()).impresiones).filter((i) => i.titulo === 'Mesa 1');
    assert.deepEqual(im.map((i) => i.destino).sort(), ['bar', 'cocina']);
    const c = im.find((i) => i.destino === 'cocina').lineas;
    assert.equal(c[0], '^^##COCINA'); assert.equal(c[1], '^^##Mesa 1'); assert.ok(c.includes('##2 x Chorrillana') && c.includes('  > Sin cebolla'));
    assert.ok(c[2].startsWith('Garzón: Administrador') && c[2].length === 42);
    await foto('cuenta');
    await boton('Pre-cuenta').click(); await aviso('Pre-cuenta');
  });
  await paso('los tickets se ven en Impresión', async () => {
    await ir('Impresión'); await p.getByText('NO VÁLIDO COMO BOLETA').first().waitFor(); await foto('impresion');
  });
  await paso('cobra en dos partes con vuelto y la mesa queda libre', async () => {
    await ir('Mesas'); await p.locator('.mesa.ocupada[data-n="1"]').first().click(); await tab('ticket');
    await p.locator('[data-act=cobrar]').click(); // consumo 34.300 + 10% = 37.730
    await p.locator('#pago-monto').fill('17.730'); await boton('Agregar pago').click();
    await boton('Efectivo').click();
    await p.locator('#pago-monto').fill('30000'); await p.getByText('el vuelto es $10.000').waitFor(); await foto('cobro');
    await p.locator('#pago-monto').press('Enter'); await p.getByText('Pagado completo').waitFor(); await foto('cobro-listo');
    await boton('Cerrar cuenta').click(); await aviso('Vuelto $10.000');
    await p.locator('.mesa:not(.ocupada)[data-n="1"]').first().waitFor();
    const c = Object.values((await datos()).cuentas).filter((x) => x.estado === 'pagada').sort((a, b) => b.cerradaEn - a.cerradaEn)[0];
    assert.equal(c.totales.total, 34300); assert.equal(c.propina, 3430);
    assert.deepEqual(c.pagos, [{ medio: 'Débito', monto: 17730 }, { medio: 'Efectivo', monto: 20000, recibido: 30000, vuelto: 10000 }]);
    assert.ok(c.turnoId && /^\d{4}-\d\d-\d\d$/.test(c.diaOp));
  });
  await paso('el garzón ve solo Mesas e Impresión y necesita a Caja para el descuento', async () => {
    await entrar('1111');
    assert.deepEqual(await grupos(), ['Operaciones']);
    await p.locator('.mesa.ocupada[data-n="3"]').click(); await tab('ticket');
    const antes = await total();
    await boton('Descuento').click(); await pin('1111'); await p.getByText('Pedro no puede autorizar esto').waitFor(); await foto('autorizar');
    await pin('2222'); await p.locator('#d-valor').fill('10'); await p.locator('#d-motivo').fill('Cumpleaños'); await boton('Aplicar descuento').click();
    await p.waitForFunction(() => document.querySelectorAll('.sumas div').length === 3);
    assert.equal(await total(), antes - Math.round(antes * 0.1));
  });
  await paso('separa una cuenta y los totales calzan', async () => {
    const d0 = Object.values((await datos()).cuentas).find((c) => c.estado === 'abierta' && c.mesaNombre === '3');
    await boton('Separar').click(); await p.locator('.pago', { hasText: 'Schop' }).locator('[data-act=sepMas]').click(); await foto('separar');
    await p.locator('[data-submit=separar] button').click(); await aviso('creada');
    const cs = Object.values((await datos()).cuentas).filter((c) => c.estado === 'abierta' && c.mesaNombre === '3');
    assert.deepEqual(cs.map((c) => c.nombre).sort(), ['A', 'B']);
    const sub = (c) => Object.values(c.items).reduce((t, l) => t + l.cant * l.precio, 0);
    assert.equal(sub(cs[0]) + sub(cs[1]), sub(d0)); assert.ok(cs.every((c) => c.descuento.valor === 10));
  });
  await paso('anula una parte de un producto enviado con el PIN de Caja', async () => {
    const antes = await total();
    await p.locator('.linea', { hasText: 'Schop' }).locator('[data-act=anularLinea]').click(); await pin('2222');
    await p.locator('#mot-cant').selectOption('1'); await p.locator('#motivo').fill('Se cayó'); await boton('Anular producto').click(); await aviso('Producto anulado');
    assert.equal(await total(), antes - 4500 * 0.9); await foto('anulado');
    const a = Object.values((await datos()).impresiones).find((i) => i.tipo === 'anulacion');
    assert.equal(a.destino, 'bar'); assert.ok(a.lineas.includes('^^##ANULACIÓN') && a.lineas.includes('Motivo: Se cayó') && a.lineas.includes('##1 x Schop 500 cc'));
  });
  await paso('un nombre con HTML se muestra como texto', async () => {
    await ir('Mesas'); await p.locator('[data-act=cuentaRapida]').click(); await p.locator('#rap').fill('<img src=x onerror=alert(1)>'); await boton('Abrir cuenta').click(); await tab('ticket');
    await p.getByRole('heading', { name: '<img src=x onerror=alert(1)>' }).waitFor();
    await boton('Anular cuenta').click(); await boton('Eliminar cuenta').click(); await p.locator('.grilla').first().waitFor();
  });
  await paso('registra un retiro y cierra el turno con la diferencia correcta', async () => {
    await entrar('2222'); await ir('Caja');
    await boton('Registrar retiro').click(); await p.locator('#mv-monto').fill('5.000'); await p.locator('#mv-motivo').fill('Hielo'); await boton('Guardar').click();
    await p.getByText('Retiro: Hielo').waitFor(); await foto('caja');
    const d = await datos(), t = Object.entries(d.turnos).find(([, x]) => x.abierto);
    const ef = Object.values(d.cuentas).filter((c) => c.turnoId === t[0]).flatMap((c) => c.pagos).filter((x) => x.medio === 'Efectivo').reduce((s, x) => s + x.monto, 0);
    const esperado = 50000 + ef - 5000;
    await boton('Cerrar turno').click();
    await p.locator('#contado').fill(String(esperado)); await p.getByText('Cuadra exacto').waitFor();
    await p.locator('#contado').fill(String(esperado - 1500)); await p.getByText('Faltan $1.500').waitFor(); await foto('cierre');
    await boton('Cerrar turno e imprimir').click(); await aviso('Turno cerrado');
    const x = (await datos()).turnos[t[0]]; assert.equal(x.abierto, false); assert.equal(x.diferencia, -1500); assert.equal(x.resumen.esperado, esperado);
    await p.locator('td.rojo', { hasText: '-$1.500' }).first().waitFor(); await foto('historial');
    await ir('Mesas'); await p.getByText('No hay un turno de caja abierto').waitFor();
    await ir('Caja'); await p.locator('#fondo').fill('50.000'); await boton('Abrir turno').click(); await boton('Cerrar turno').waitFor();
  });
  await paso('los reportes de 7 días suman lo mismo que los datos y el CSV baja', async () => {
    await entrar('1234'); await ir('Reportes'); await boton('Últimos 7 días').click();
    await p.getByRole('heading', { name: 'Ventas por día' }).waitFor(); await foto('reportes');
    for (const h of ['Ventas por hora', 'Ventas por categoría', 'Cobrado por medio de pago', 'Productos más vendidos', 'Por garzón']) assert.ok(await p.getByRole('heading', { name: h }).count(), h);
    const [a, b] = await Promise.all([p.locator('#desde').inputValue(), p.locator('#hasta').inputValue()]);
    const suma = Object.values((await datos()).cuentas).filter((c) => c.estado === 'pagada' && c.diaOp >= a && c.diaOp <= b).reduce((t, c) => t + c.totales.total, 0);
    assert.equal(num(await p.locator('.cifra strong').first().textContent()), suma);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-act=csvProductos]').click()]);
    const csv = readFileSync(await dl.path()); assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf]); assert.ok(csv.toString().includes('Producto;Categoría;Cantidad;Monto'));
  });
  await paso('importa productos desde Excel, crea mesas y un garzón que entra', async () => {
    await ir('Administración'); await foto('admin-carta'); await boton('Importar desde Excel').click();
    await p.locator('#imp-txt').fill('Nombre\tCategoría\tPrecio\tVa a\nTequeños (8)\tPara compartir\t$6.900\tCocina\nChorrillana\tPara compartir\t$15.500\tCocina\nFernet\tCócteles\t5.900\tBar\nMala fila\t\t');
    await p.getByText('3 productos para importar').waitFor(); await foto('importar'); await boton('Importar').click();
    const ps = Object.values((await datos()).productos); assert.equal(ps.length, 30); assert.equal(ps.find((x) => x.nombre === 'Chorrillana').precio, 15500);
    await boton('Mesas', ).last().click(); await boton('Crear varias mesas').click();
    await p.locator('#v-pre').fill('P'); await p.locator('#v-hasta').fill('6'); await boton('Crear mesas').click(); await aviso('6 mesas creadas'); await foto('admin-mesas');
    await boton('Usuarios').click(); await boton('+ Usuario').click(); await p.locator('#u-nombre').fill('Ignacia'); await p.locator('#u-pin').fill('1111'); await boton('Guardar').click(); await aviso('ya lo usa otra persona');
    await p.locator('#u-pin').fill('5555'); await boton('Guardar').click(); await aviso('Usuario guardado');
    await boton('Configuración').click(); await foto('admin-config');
    await entrar('5555'); assert.equal(await p.locator('.quien strong').textContent(), 'Ignacia');
  });
  await paso('lo escrito en un formulario no se pierde cuando llegan cambios de otra pestaña', async () => {
    await entrar('1234'); await p.locator('[data-act=cuentaRapida]').click(); await p.locator('#rap').fill('Retiro Juan');
    const otra = await ctx.newPage(); await otra.goto(URL_APP); await otra.locator('.teclado').waitFor();
    for (const d of '3333') await otra.locator(`[data-act=pin][data-k="${d}"]`).click();
    await otra.locator('.mesa:not(.ocupada)[data-n="9"]').click(); await otra.locator('.cuenta').waitFor();
    await p.locator('.mesa.ocupada[data-n="9"]').waitFor({ state: 'attached' });
    assert.equal(await p.locator('#rap').inputValue(), 'Retiro Juan'); await otra.close(); await p.keyboard.press('Escape');
  });
  await paso('botones de 44 px o más y sin errores en la consola', async () => {
    const chicos = await p.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetHeight && (b.offsetHeight < 44)).map((b) => b.textContent.trim().slice(0, 30)));
    assert.deepEqual(chicos, []); assert.deepEqual(consola, []);
  });
  await ctx.close();
}

await recorrido('escritorio-claro', { ancho: 1280, alto: 800, tema: 'light' });
await recorrido('celular-oscuro', { ancho: 390, alto: 844, tema: 'dark' });
await recorrido('escritorio-oscuro', { ancho: 1280, alto: 800, tema: 'dark' });
await recorrido('celular-claro', { ancho: 390, alto: 844, tema: 'light' });
await nav.close(); servidor.close();
console.log(fallas ? `\n${fallas} pasos fallaron` : '\nTodo pasó');
process.exitCode = fallas ? 1 : 0;
