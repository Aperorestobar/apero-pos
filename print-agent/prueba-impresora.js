// Uso: npm run prueba -- 192.168.1.50 [puerto]
import { armarTicket, enviarAImpresora } from './escpos.js';

const [ip, puerto = 9100] = process.argv.slice(2);
if (!ip) {
  console.error('Falta la IP de la impresora. Ejemplo: npm run prueba -- 192.168.1.50');
  process.exit(1);
}
const ticket = armarTicket([
  '^^##APERO POS', '^^Prueba de impresión', '--',
  'Tildes: á é í ó ú Á É Í Ó Ú', 'Eñes: ñ Ñ  Diéresis: ü', 'Signos: ¿Qué? ¡Sí! 5°', '--',
  '##2 x Piña colada', '  > Sin azúcar', '**Línea en negrita', '--', '^^Si se lee bien, la impresora quedó lista',
]);
try {
  await enviarAImpresora(ip, ticket, Number(puerto));
  console.log('Ticket enviado. Revisa que haya salido completo y con las tildes correctas.');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
