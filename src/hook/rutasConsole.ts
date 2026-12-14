import { parsearRutas, type ConfigHook, type RutaTienda } from './config';

/**
 * Las rutas del receptor salen del console: cada tienda Olo dada de alta en
 * Montaje es una ruta (vendorId -> URL interna + llave de la tienda). Asi dar de
 * alta o borrar una tienda no obliga a tocar OLO_HOOK_ROUTES a mano.
 *
 * Las del env quedan de respaldo y el console gana si los dos traen el mismo
 * restaurante. Si el console no responde se conservan las ultimas que se
 * leyeron: un console reiniciandose no puede dejar al receptor sin rutas, porque
 * un evento sin ruta se confirma a Olo y se pierde.
 */
export class RutasDelConsole {
    private ultimaFirma = '';

    constructor(
        private cfg: ConfigHook,
        private respaldo: Map<string, RutaTienda>,
        private fetchImpl: typeof fetch = fetch
    ) {}

    /** true si leyo del console. Cambia cfg.rutas en el lugar: el receptor la usa viva. */
    async refrescar(): Promise<boolean> {
        const c = this.cfg.console;
        if (!c) return false;
        let delConsole: Map<string, RutaTienda>;
        try {
            const r = await this.fetchImpl(`${c.url}/api/olo/routes`, {
                headers: { 'X-EC4-Key': c.token },
                signal: AbortSignal.timeout(10_000)
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const j: any = await r.json();
            delConsole = parsearRutas(j?.rutas ?? {});
        } catch (e: any) {
            console.warn(`No se pudieron leer las rutas del console (${e.message}): se siguen usando las ${this.cfg.rutas.size} que habia.`);
            return false;
        }

        const nuevas = new Map([...this.respaldo, ...delConsole]);
        this.cfg.rutas.clear();
        for (const [k, v] of nuevas) this.cfg.rutas.set(k, v);

        // Solo se avisa cuando cambian; la llave no sale en el log.
        const firma = [...nuevas].map(([k, r]) => `${k}->${r.storeId}@${r.baseUrl}`).sort().join(', ');
        if (firma !== this.ultimaFirma) {
            console.log(`Rutas (${nuevas.size}): ${firma || '(ninguna)'}`);
            this.ultimaFirma = firma;
        }
        return true;
    }
}
