import { afterEach, describe, expect, test } from 'bun:test';
import { leerConfigHook } from '../../src/hook/config';
import { OutboxSqlite } from '../../src/hook/outbox';
import { crearReceptor, type EventForwarder, type ResultadoEntrega } from '../../src/hook/receptor';
import { RutasDelConsole } from '../../src/hook/rutasConsole';
import type { Pendiente } from '../../src/hook/outbox';
import type { RutaTienda } from '../../src/hook/config';
import { firmarWebhook } from '../../src/services/oloWebhook.service';

const SECRETO = 'secreto-de-prueba-no-real';
const URL_DESTINO = 'https://hook.example.test/olo/webhook';
const TIENDA = '10000000000000001';

class ForwarderFalso implements EventForwarder {
    entregas: { storeId: string; p: Pendiente }[] = [];
    async entregar(ruta: RutaTienda, p: Pendiente): Promise<ResultadoEntrega> {
        this.entregas.push({ storeId: ruta.storeId, p });
        return { ok: true, status: 200, reintentable: false };
    }
}

let n = 0;
function peticion(tipo: string, body: string, id = `m-${++n}`) {
    const ts = '638670000000000000';
    return new Request('http://localhost/olo/webhook', {
        method: 'POST',
        headers: {
            'X-Olo-Event-Type': tipo,
            'X-Olo-Message-Id': id,
            'X-Olo-Timestamp': ts,
            'X-Olo-Signature': firmarWebhook(SECRETO, URL_DESTINO, body, id, ts)
        },
        body
    });
}

const orden = `{"id":"0f0e0d0c-0000-4000-8000-000000000001","orderId":1,"vendorId":${TIENDA},"vendorIdString":"${TIENDA}","customer":{"firstName":"Ana","email":"ana@example.test"}}`;
const agotado = `[{"locationId":"${TIENDA}","productId":"90000000000000011","isAvailable":false}]`;

const base = {
    OLO_WEBHOOK_SECRET: SECRETO,
    OLO_WEBHOOK_URL: URL_DESTINO,
    OLO_HOOK_ROUTES: JSON.stringify({ [TIENDA]: { storeId: 'tienda', baseUrl: 'http://t.test', key: 'k' } })
};

let restaurar: (() => void) | undefined;
afterEach(() => { restaurar?.(); restaurar = undefined; });
function silencio() {
    const w = console.warn, l = console.log;
    console.warn = () => {};
    console.log = () => {};
    restaurar = () => { console.warn = w; console.log = l; };
}

describe('filtro de eventos (OLO_HOOK_FORWARD_EVENTS)', () => {
    test('por defecto las ordenes se confirman, se cuentan y NO se guardan ni se reenvian', async () => {
        const cfg = leerConfigHook(base);
        const outbox = new OutboxSqlite(':memory:');
        const fw = new ForwarderFalso();
        const r = crearReceptor(cfg, outbox, fw);

        const res = await r.manejar(peticion('OrderPlaced', orden));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true, filtrado: true });
        await r.entregarPendientes();

        expect(fw.entregas).toHaveLength(0);
        expect(outbox.metricas(0).pendientes + outbox.metricas(0).entregados).toBe(0);
        expect(r.metricas.filtrados.OrderPlaced).toBe(1);
        expect(r.metricas.sinRuta).toBe(0);
    });

    test('por defecto los agotados si se reenvian', async () => {
        const cfg = leerConfigHook(base);
        const fw = new ForwarderFalso();
        const r = crearReceptor(cfg, new OutboxSqlite(':memory:'), fw);
        await r.manejar(peticion('MenuItemAvailabilityChanged', agotado));
        await r.entregarPendientes();
        expect(fw.entregas.map(e => e.p.eventType)).toEqual(['MenuItemAvailabilityChanged']);
    });

    test('un reintento de Olo de una orden filtrada cuenta como duplicado', async () => {
        const r = crearReceptor(leerConfigHook(base), new OutboxSqlite(':memory:'), new ForwarderFalso());
        await r.manejar(peticion('OrderPlaced', orden, 'mismo'));
        await r.manejar(peticion('OrderPlaced', orden, 'mismo'));
        expect(r.metricas.filtrados.OrderPlaced).toBe(1);
        expect(r.metricas.duplicados).toBe(1);
    });

    test('"*" reenvia todo y una lista reenvia solo lo listado', () => {
        expect(leerConfigHook({ ...base, OLO_HOOK_FORWARD_EVENTS: '*' }).reenviar).toBe('*');
        const lista = leerConfigHook({ ...base, OLO_HOOK_FORWARD_EVENTS: 'OrderPlaced, MenuItemAvailabilityChanged' }).reenviar;
        expect(lista).toEqual(new Set(['OrderPlaced', 'MenuItemAvailabilityChanged']));
    });
});

describe('rutas desde el console', () => {
    const conConsole = { ...base, OLO_HOOK_ROUTES: '', CONSOLE_URL: 'http://console.test/', OLO_HOOK_CONSOLE_TOKEN: 'tk' };

    test('CONSOLE_URL sin token no arranca', () => {
        expect(() => leerConfigHook({ ...base, CONSOLE_URL: 'http://console.test' })).toThrow();
    });

    test('lee las rutas con la llave del receptor y el console gana sobre el env', async () => {
        silencio();
        const cfg = leerConfigHook({
            ...conConsole,
            OLO_HOOK_ROUTES: JSON.stringify({
                [TIENDA]: { storeId: 'vieja', baseUrl: 'http://vieja.test', key: 'k0' },
                '20000000000000002': { storeId: 'solo-env', baseUrl: 'http://env.test', key: 'k2' }
            })
        });
        let pedido: Request | null = null;
        const fetchFalso = (async (url: string, init: RequestInit) => {
            pedido = new Request(url, init);
            return Response.json({ rutas: { [TIENDA]: { storeId: 'grant-ave', baseUrl: 'http://grant.internal:8080/', key: 'k1' } } });
        }) as unknown as typeof fetch;

        const rc = new RutasDelConsole(cfg, new Map(cfg.rutas), fetchFalso);
        expect(await rc.refrescar()).toBe(true);
        expect(pedido!.url).toBe('http://console.test/api/olo/routes');
        expect(pedido!.headers.get('X-EC4-Key')).toBe('tk');
        expect(cfg.rutas.get(TIENDA)).toEqual({ storeId: 'grant-ave', baseUrl: 'http://grant.internal:8080', key: 'k1' });
        expect(cfg.rutas.get('20000000000000002')?.storeId).toBe('solo-env');
    });

    test('si el console falla se conservan las rutas que habia', async () => {
        silencio();
        const cfg = leerConfigHook(conConsole);
        let falla = false;
        const fetchFalso = (async () => falla
            ? new Response('caido', { status: 502 })
            : Response.json({ rutas: { [TIENDA]: { storeId: 'grant-ave', baseUrl: 'http://g', key: 'k' } } })) as unknown as typeof fetch;
        const rc = new RutasDelConsole(cfg, new Map(), fetchFalso);
        await rc.refrescar();
        falla = true;
        expect(await rc.refrescar()).toBe(false);
        expect(cfg.rutas.get(TIENDA)?.storeId).toBe('grant-ave');
    });

    test('una tienda borrada en el console deja de tener ruta', async () => {
        silencio();
        const cfg = leerConfigHook(conConsole);
        let rutas: any = { [TIENDA]: { storeId: 'grant-ave', baseUrl: 'http://g', key: 'k' } };
        const rc = new RutasDelConsole(cfg, new Map(), (async () => Response.json({ rutas })) as unknown as typeof fetch);
        await rc.refrescar();
        rutas = {};
        await rc.refrescar();
        expect(cfg.rutas.size).toBe(0);
    });
});
