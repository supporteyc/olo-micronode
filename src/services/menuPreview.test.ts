import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vendorExportParser } from './vendorExport.parser';
import { aplanarVendorExport } from './menuFlatten.service';
import { buscadorDe, menuConfigSize } from '../config/menuConfig';

/**
 * La vista previa del alta en el console aplana el menu con un MENU_CONFIG que
 * no es el del env. Tiene que dar lo mismo que daria ese MENU_CONFIG puesto en
 * el env, sin tocar el de la tienda.
 */

const xml = readFileSync(join(import.meta.dir, '..', '..', 'fixtures', 'vendor-export', 'real-shape.xml'), 'utf-8');
const menu = vendorExportParser.parsear(xml);

describe('vista previa con otro MENU_CONFIG', () => {

    test('solo pasan las categorias del config que se manda, con su numero de menu', () => {
        const filas = aplanarVendorExport(menu, 1, buscadorDe([['shakes', 3]]));
        const productos = filas.filter(f => f.item_type === 'PRODUCT');
        expect(productos.length).toBeGreaterThan(0);
        expect(new Set(productos.map(f => f.category))).toEqual(new Set(['Shakes']));
        expect(filas.every(f => f.menu_number === 3)).toBe(true);
    });

    test('config vacio: no pasa nada', () => {
        expect(aplanarVendorExport(menu, 1, buscadorDe([]))).toEqual([]);
    });

    test('no cambia el MENU_CONFIG de la tienda', () => {
        const antes = menuConfigSize();
        buscadorDe([['Burgers', 1], ['Shakes', 2]]);
        expect(menuConfigSize()).toBe(antes);
    });

    test('un config mal escrito se rechaza', () => {
        expect(() => buscadorDe('Burgers')).toThrow();
        expect(() => buscadorDe([['Burgers']])).toThrow();
    });
});
