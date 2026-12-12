import { describe, expect, it } from 'vitest';
import { parseLicenciaTransito } from '../src/flito-logistica-barcode';

// Bug #15022 — el PDF417 del reverso de una LT real trae 337 caracteres en 24 campos separados por espacios
// (algunos dobles) y un «#» en la dirección:
//   D11 O4 D10 | A7 A7 A4 A9 | A3 D2 # D2 D2 A4 D3 A8 D1 | /9j/…(160) | X6 X17 X17 D15 X7 A1 A6
//   n.º licencia, tipo y n.º de documento | nombre | dirección | foto | placa, VIN, chasis, motor, …, combustible
// Esta muestra respeta esa ESTRUCTURA con datos inventados: ningún dato real en el repositorio.
// La foto son los primeros 160 caracteres del base64 de un JPEG gris de 8×8 inventado, como en la real.
const FOTO = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAA';
const LT_SINTETICA = [
  '90000000001 C.C. 1000000001  ', // espacio doble tras el documento
  'PERSONA PRUEBAS DEMO FICTICIOS   ', // tres espacios entre nombre y dirección
  'CLL 00 # 00 00 ZONA 000 INVENTAD 0  ',
  `${FOTO}  `,
  'ABC123 ZZZ00000000000001 ZZZ00000000000002 000000000000001 MOD0001 X   DIESEL',
].join('');

describe('parseLicenciaTransito — estructura real del reverso de la LT (Bug #15022)', () => {
  it('la muestra sintética tiene la forma de la real: 337 caracteres, 24 campos, 30 espacios y un «#»', () => {
    expect(LT_SINTETICA).toHaveLength(337);
    expect(LT_SINTETICA.trim().split(/\s+/)).toHaveLength(24);
    expect(LT_SINTETICA.split(' ').length - 1).toBe(30);
    expect(LT_SINTETICA.split('#').length - 1).toBe(1);
    expect(FOTO).toHaveLength(160);
  });

  it('reconoce los 10 campos, con placa y VIN, que son los que exige el escáner', () => {
    expect(parseLicenciaTransito(LT_SINTETICA)).toEqual({
      numeroLicencia: '90000000001',
      tipoDocumento: 'C.C.',
      propietarioDocumento: '1000000001',
      propietarioNombre: 'PERSONA PRUEBAS DEMO FICTICIOS',
      direccion: 'CLL 00 # 00 00 ZONA 000 INVENTAD 0',
      fotoBase64: FOTO,
      placa: 'ABC123',
      vin: 'ZZZ00000000000001',
      numeroMotor: '000000000000001',
      combustible: 'DIESEL',
    });
  });

  it('da lo mismo si el lector entrega saltos de línea, tabuladores o espacios a los lados', () => {
    const variantes = [
      LT_SINTETICA.replace(/ +/g, '\n'),
      `\t ${LT_SINTETICA.replace(/ +/g, '\t')} \r\n`,
    ];
    for (const v of variantes) expect(parseLicenciaTransito(v)).toEqual(parseLicenciaTransito(LT_SINTETICA));
  });

  it('un código que no es de una LT da null: el escáner avisa y sigue leyendo', () => {
    const ajenos = [
      '',
      'https://www.ejemplo.gov.co/consulta?codigo=123',
      '7701234567890',
      'ABC 123 DEF',
      // Documento de identidad inventado: nombre y fechas, sin foto ni VIN.
      '0000000001 PERSONA PRUEBAS DEMO FICTICIOS M 19900101 O+',
    ];
    for (const raw of ajenos) expect(parseLicenciaTransito(raw)).toBeNull();
    expect(parseLicenciaTransito(undefined as unknown as string)).toBeNull();
  });
});
