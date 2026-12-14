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
const LADO = 'olo';

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms));

async function pedirConfig(): Promise<void> {
    const consola = (process.env.CONSOLE_URL || '').trim().replace(/\/+$/, '');
    const key = (process.env.LOCATION_KEY || '').trim();

    if (!consola || !key) {
        console.log('Sin CONSOLE_URL / LOCATION_KEY: se arranca solo con las variables del entorno.');
        return;
    }

    const url = `${consola}/api/config/${encodeURIComponent(key)}?side=${LADO}`;

    // El console y las tiendas suelen arrancar a la vez (un redeploy de todo):
    // se reintenta en vez de morir, que el console tarda unos segundos en estar.
    for (let intento = 1; ; intento++) {
        try {
            const res = await fetch(url, {
                headers: { 'X-EC4-Key': process.env.SERVICE_TOKEN || '' },
                signal: AbortSignal.timeout(10_000)
            });

            // Llave o key equivocada no se arregla reintentando.
            if (res.status === 401) {
                console.error(`El console rechazo la llave de "${key}". Revisa LOCATION_KEY y SERVICE_TOKEN.`);
                process.exit(1);
            }
            if (!res.ok) throw new Error(`HTTP ${res.status}`);

            const { env } = await res.json() as { env: Record<string, string> };
            let puestas = 0;
            for (const [k, v] of Object.entries(env)) {
                if (process.env[k] === undefined || process.env[k] === '') {
                    process.env[k] = String(v);
                    puestas++;
                }
            }
            console.log(`Config de "${key}" (${LADO}) recibida del console: ${puestas} variables.`);
            return;

        } catch (e: any) {
            const ms = Math.min(30_000, 2_000 * intento);
            console.warn(`No se pudo pedir la config al console (${e?.message}). Reintento en ${ms / 1000} s…`);
            await esperar(ms);
        }
    }
}

await pedirConfig();
await import('./index');
