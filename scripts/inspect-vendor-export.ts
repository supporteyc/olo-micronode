import dotenv from 'dotenv';
dotenv.config({ quiet: true });

// En Railway la config de Olo la manda el console al arrancar el nodo: el
// script la pide igual, si no correria en mock.
import { pedirConfig } from '../src/config/consola';
await pedirConfig();

import { mkdirSync, writeFileSync } from 'node:fs';
import { XMLParser } from 'fast-xml-parser';
import { leerConfigOlo } from '../src/config/olo';
import { OloApiService } from '../src/services/oloApi.service';

/**
 * Baja el Vendor Export real y muestra su estructura (etiquetas y atributos por
 * ruta, con cuantas veces aparece cada una). El XML completo queda en
 * .data/vendor-export.xml, que esta en el .gitignore.
 *
 *   bun run scripts/inspect-vendor-export.ts
 *
 * Usa OLO_ENV, OLO_CLIENT_ID, OLO_CLIENT_SECRET y OLO_VENDOR_ID del .env local.
 * No imprime credenciales.
 */

const cfg = leerConfigOlo();
const api = new OloApiService(cfg);
const xml = await api.descargarVendorExport(cfg.vendorId);

mkdirSync('.data', { recursive: true });
writeFileSync('.data/vendor-export.xml', xml);
console.log(`XML guardado en .data/vendor-export.xml (${xml.length} caracteres)\n`);

const raiz = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, parseAttributeValue: false }).parse(xml);

const rutas = new Map<string, { veces: number; atributos: Set<string> }>();
function recorrer(nodo: any, ruta: string) {
    const lista = Array.isArray(nodo) ? nodo : [nodo];
    for (const n of lista) {
        const r = rutas.get(ruta) ?? { veces: 0, atributos: new Set<string>() };
        r.veces++;
        rutas.set(ruta, r);
        if (!n || typeof n !== 'object') continue;
        for (const [k, v] of Object.entries(n)) {
            if (k.startsWith('@')) r.atributos.add(k.slice(1));
            else if (k !== '#text') recorrer(v, `${ruta}/${k}`);
        }
    }
}
for (const [k, v] of Object.entries(raiz)) if (!k.startsWith('?')) recorrer(v, k);

for (const [ruta, r] of rutas) {
    const attrs = [...r.atributos].slice(0, 15).join(', ');
    console.log(`${ruta}  x${r.veces}${attrs ? `  [${attrs}]` : ''}`);
}
