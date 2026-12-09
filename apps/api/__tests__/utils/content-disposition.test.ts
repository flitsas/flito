// Bug #14908 — con multer en UTF-8, un nombre con caracteres > U+00FF hacía lanzar ERR_INVALID_CHAR
// a `res.setHeader('Content-Disposition', …)` en las descargas de drivers/fleet (500).
import http from 'node:http';
import { describe, it, expect } from 'vitest';
import { contentDispositionArchivo } from '../../src/shared/utils/content-disposition.js';

const NOMBRE = 'Cédula – José’s €.pdf';

function filenameEstrella(cabecera: string): string {
  const m = /filename\*=UTF-8''([^;]+)/.exec(cabecera);
  if (!m) throw new Error(`sin filename*: ${cabecera}`);
  return decodeURIComponent(m[1]);
}

function respaldo(cabecera: string): string {
  const m = /filename="([^"]*)"/.exec(cabecera);
  if (!m) throw new Error(`sin filename: ${cabecera}`);
  return m[1];
}

describe('contentDispositionArchivo', () => {
  it('la cabecera con caracteres > U+00FF se acepta en setHeader y filename* decodifica al nombre original', () => {
    const cabecera = contentDispositionArchivo(NOMBRE);
    const res = new http.ServerResponse(new http.IncomingMessage(null as never));
    expect(() => res.setHeader('Content-Disposition', cabecera)).not.toThrow();
    expect(cabecera.startsWith('attachment; ')).toBe(true);
    expect(filenameEstrella(cabecera)).toBe(NOMBRE);
    expect(respaldo(cabecera)).toMatch(/^[\x20-\x7e]+$/);
    expect(respaldo(cabecera)).toContain('Cedula');
  });

  it('el patrón anterior (filename sin codificar) es el que lanzaba ERR_INVALID_CHAR', () => {
    const res = new http.ServerResponse(new http.IncomingMessage(null as never));
    expect(() => res.setHeader('Content-Disposition', `attachment; filename="${NOMBRE}"`)).toThrow(/Invalid character/);
  });

  it('el respaldo ASCII no deja comillas, barras invertidas ni caracteres de control', () => {
    const cabecera = contentDispositionArchivo('a"b\\c\r\nd\u0000e.pdf');
    const seguro = [...respaldo(cabecera)].every((c) => {
      const code = c.charCodeAt(0);
      return code >= 0x20 && code < 0x7f && c !== '"' && c !== '\\';
    });
    expect(seguro).toBe(true);
    expect(cabecera).not.toMatch(/[\r\n]/);
    expect(filenameEstrella(cabecera)).toBe('a"b\\c\r\nd\u0000e.pdf');
  });

  it('tilde combinante (NFD de Safari) y emoji', () => {
    const nombre = 'José 📄.pdf';
    const cabecera = contentDispositionArchivo(nombre);
    expect(respaldo(cabecera)).toBe('Jose __.pdf');
    expect(filenameEstrella(cabecera)).toBe(nombre);
  });

  it('nombre nulo o vacío cae a «documento» y se respeta inline', () => {
    expect(contentDispositionArchivo(null)).toBe(`attachment; filename="documento"; filename*=UTF-8''documento`);
    expect(contentDispositionArchivo('  ', 'inline')).toBe(`inline; filename="documento"; filename*=UTF-8''documento`);
  });
});
