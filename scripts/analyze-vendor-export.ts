import dotenv from 'dotenv';
dotenv.config({ quiet: true });

// En Railway la config de Olo la manda el console al arrancar el nodo: el
// script la pide igual, si no correria en mock.
import { pedirConfig } from '../src/config/consola';
await pedirConfig();

import { readFileSync } from 'node:fs';
import { XMLParser } from 'fast-xml-parser';
import { leerConfigOlo } from '../src/config/olo';
import { OloApiService } from '../src/services/oloApi.service';

/**
 * Analiza el Vendor Export real para ver que trae Olo y que se pierde al
 * aplanarlo: precios en 0, precios que vienen de una opcion (tamanos),
 * grupos anidados, imagenes, horarios, calorias. Solo imprime conteos y
 * ejemplos de nombres y precios del menu (informacion publica). Se corre dentro
 * de Railway porque Olo bloquea IPs de fuera:
 *
 *   bun run scripts/analyze-vendor-export.ts
 */

// Con un archivo como argumento lo lee de ahi (para probar con un fixture).
const xml = process.argv[2]
    ? readFileSync(process.argv[2], 'utf-8')
    : await (async () => { const cfg = leerConfigOlo(); return new OloApiService(cfg).descargarVendorExport(cfg.vendorId); })();

const LISTAS = new Set(['category', 'product', 'optiongroup', 'option', 'image', 'timerange', 'tag', 'price']);
const raiz = new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false, parseAttributeValue: false,
    isArray: n => LISTAS.has(n)
}).parse(xml);

const r = raiz.restaurant;
// Elementos vacios (<modifiers/>) que el parser deja como texto: no son atributos.
const ELEMENTOS = new Set(['modifiers', 'unavailablehandoffmodes', 'images', 'tags', 'availability']);
const lista = (n: any, c: string, e: string): any[] => (n?.[c] && typeof n[c] === 'object' ? n[c][e] : undefined) ?? [];
const num = (s: any) => (s === undefined || s === '' ? null : Number(s));

const atributosProducto = new Set<string>();
const atributosOpcion = new Set<string>();
const atributosGrupo = new Set<string>();
const idsVistos = new Map<string, string[]>();
let productos = 0, costoCero = 0, conImagen = 0, conHorario = 0, conHandoffNo = 0;
let gruposN1 = 0, gruposAnidados = 0, opcionesN1 = 0, opcionesAnidadas = 0;
let opcionesAjustanPrecio = 0, opcionesConCosto = 0, gruposObligatorios = 0;
const ejemplosCero: string[] = [];
const ejemplosAjuste: string[] = [];
const ejemplosHorario: string[] = [];
const ejemplosAnidado: string[] = [];
const gruposImagen = new Set<string>();
const porCategoria: string[] = [];

function recorrerGrupos(grupos: any[], nivel: number, ruta: string) {
    for (const g of grupos) {
        Object.keys(g).forEach(k => typeof g[k] !== 'object' && atributosGrupo.add(k));
        if (nivel === 1) gruposN1++; else gruposAnidados++;
        if (g.mandatory === 'true') gruposObligatorios++;
        if (nivel > 1 && ejemplosAnidado.length < 6) ejemplosAnidado.push(`${ruta} > ${g.description}`);
        for (const o of lista(g, 'options', 'option')) {
            Object.keys(o).forEach(k => typeof o[k] !== 'object' && atributosOpcion.add(k));
            if (nivel === 1) opcionesN1++; else opcionesAnidadas++;
            if (num(o.cost)) opcionesConCosto++;
            if (o.adjustsparentprice === 'true') {
                opcionesAjustanPrecio++;
                if (ejemplosAjuste.length < 10) ejemplosAjuste.push(`${ruta} > ${g.description} > ${o.name} (cost ${o.cost})`);
            }
            recorrerGrupos(lista(o, 'modifiers', 'optiongroup'), nivel + 1, `${ruta} > ${o.name}`);
        }
    }
}

for (const c of lista(r.menu, 'categories', 'category')) {
    const ps = lista(c, 'products', 'product');
    porCategoria.push(`${c.name}: ${ps.length}`);
    for (const p of ps) {
        productos++;
        Object.keys(p).forEach(k => typeof p[k] !== 'object' && !ELEMENTOS.has(k) && atributosProducto.add(k));
        idsVistos.set(p.id, [...(idsVistos.get(p.id) ?? []), c.name]);
        if (!num(p.cost)) {
            costoCero++;
            if (ejemplosCero.length < 12) ejemplosCero.push(`${c.name} > ${p.name} (cost "${p.cost ?? ''}")`);
        }
        const imgs = lista(p, 'images', 'image');
        if (imgs.length) { conImagen++; imgs.forEach((i: any) => gruposImagen.add(i.groupname)); }
        const rangos = lista(p?.availability, 'times', 'timerange');
        if (rangos.length) {
            conHorario++;
            if (ejemplosHorario.length < 5) {
                const t = rangos.slice(0, 2).map((x: any) => `${x.from?.day} ${x.from?.time}-${x.to?.time}`).join(', ');
                ejemplosHorario.push(`${c.name} > ${p.name}: ${t}${rangos.length > 2 ? ` (+${rangos.length - 2})` : ''}`);
            }
        }
        if (p.unavailablehandoffmodes && typeof p.unavailablehandoffmodes === 'object') conHandoffNo++;
        recorrerGrupos(lista(p, 'modifiers', 'optiongroup'), 1, `${c.name} > ${p.name}`);
    }
}

const repetidos = [...idsVistos.entries()].filter(([, cs]) => cs.length > 1);

const out = (t: string, v: any = '') => console.log(v === '' ? t : `${t}: ${v}`);
out('== Restaurante', `${r.name} (${r.id})`);
out('Categorias', lista(r.menu, 'categories', 'category').length);
porCategoria.forEach(x => out(`  ${x}`));
out('\n== Productos', productos);
out('Atributos de producto', [...atributosProducto].join(', '));
out('Con cost 0 o vacio', costoCero);
ejemplosCero.forEach(x => out(`  ${x}`));
out('Con imagen', `${conImagen} (grupos: ${[...gruposImagen].join(', ')})`);
out('Con horario (availability/times)', conHorario);
ejemplosHorario.forEach(x => out(`  ${x}`));
out('Con unavailablehandoffmodes', conHandoffNo);
out('Repetidos en varias categorias', repetidos.length);
repetidos.slice(0, 5).forEach(([id, cs]) => out(`  ${id}: ${cs.join(' | ')}`));
out('\n== Modificadores');
out('Atributos de optiongroup', [...atributosGrupo].join(', '));
out('Atributos de opcion', [...atributosOpcion].join(', '));
out('Grupos nivel 1 / anidados', `${gruposN1} / ${gruposAnidados}`);
out('Opciones nivel 1 / anidadas', `${opcionesN1} / ${opcionesAnidadas}`);
out('Grupos obligatorios (mandatory)', gruposObligatorios);
out('Opciones con costo > 0', opcionesConCosto);
out('Opciones con adjustsparentprice=true', opcionesAjustanPrecio);
ejemplosAjuste.forEach(x => out(`  ${x}`));
out('Ejemplos de grupos anidados');
ejemplosAnidado.forEach(x => out(`  ${x}`));
