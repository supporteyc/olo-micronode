import dotenv from 'dotenv';
dotenv.config({ quiet: true });

/**
 * Arranque: pide la config de esta tienda al console y DESPUES carga el nodo.
 * Mismo esquema que ec4toast-node (src/boot.ts).
 *
 * Con el console, en Railway bastan cuatro variables:
 *
 *   CONSOLE_URL=http://ec4-console.railway.internal:4000
 *   LOCATION_KEY=nifty-fiftys-grant-ave
 *   SERVICE_TOKEN=...   (la llave de la tienda, la genera el console)
 *   PORT=8080
 *
 * y el console manda el resto: OLO_*, MENU_CONFIG, DATABASE_URL, TENANT_NAME...
 *
 * Va ANTES del import del nodo: los modulos leen process.env al cargarse
 * (MENU_CONFIG, la config de Olo, Prisma su DATABASE_URL).
 *
 * Lo que ya este definido en el entorno gana sobre lo que manda el console: asi
 * se puede pisar una variable puntual sin tocar la tienda. Sin CONSOLE_URL el
 * nodo arranca como siempre, solo con su .env.
 */
import { pedirConfig } from './config/consola';

await pedirConfig();
await import('./index');
