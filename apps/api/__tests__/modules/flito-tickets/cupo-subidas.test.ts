// Épica #15202 (RN-TCK-31) — el cupo de subidas vuelve aunque el cliente corte la conexión, antes de leer el archivo o mientras sube. Si no
// volviera, dos cortes dejarían a ese sistema o a esa persona en 429 hasta reiniciar la api.
import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import type { Request, Response } from 'express';
import { expect, it, vi } from 'vitest';

vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
const { conArchivo, tomarCupo } = await import('../../../src/modules/flito-tickets/flito-tickets.adjuntos.js');

/** Sube a medias y corta. `antes`: lo que espera el servidor hasta llegar a `conArchivo`. Devuelve cómo terminó. */
async function cortar(quien: string, antes: (req: Request, res: Response) => Promise<unknown>, cuandoCortar: () => Promise<unknown>) {
  const guardar = vi.fn();
  let terminar!: (r: unknown) => void;
  const fin = new Promise((r) => { terminar = r; });
  const servidor = http.createServer((req, res) => {
    void antes(req as Request, res as Response).then(() => conArchivo(req as Request, res as Response, quien, guardar)).then(terminar, terminar);
  });
  servidor.listen(0, '127.0.0.1');
  await new Promise((r) => { servidor.once('listening', r); });
  const r = http.request({ port: (servidor.address() as AddressInfo).port, host: '127.0.0.1', method: 'POST',
    headers: { 'Content-Type': 'multipart/form-data; boundary=L', 'Content-Length': 5_000_000 } });
  r.on('error', () => undefined);
  r.write('--L\r\nContent-Disposition: form-data; name="archivo"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4');
  try {
    await cuandoCortar();
    r.destroy();
    const resultado = await Promise.race([fin, new Promise((ok) => { setTimeout(ok, 1500, 'sin terminar'); })]);
    expect(guardar).not.toHaveBeenCalled();
    return resultado;
  } finally { servidor.closeAllConnections(); servidor.close(); }
}
const libres = (quien: string) => {
  const cupos = [tomarCupo(quien), tomarCupo(quien)];
  for (const soltar of cupos) soltar?.();
  return cupos.filter(Boolean).length;
};

it('si ya cortó cuando toca leer el archivo (mientras se buscaba el ticket), termina y el cupo vuelve', async () => {
  let entro!: () => void;
  const enElServidor = new Promise<void>((r) => { entro = r; });
  const resultado = await cortar('sistema:antes', async (req, res) => {
    const cierres = Promise.all([req, res].map((x) => new Promise((ok) => { x.once('close', ok); })));
    entro();
    await cierres;
    await new Promise(setImmediate);
  }, () => enElServidor);
  expect(resultado).toMatchObject({ status: 400, codigo: 'archivo_no_valido' });
  expect(libres('sistema:antes')).toBe(2);
});

it('si corta mientras sube, la lectura termina y el cupo vuelve', async () => {
  const resultado = await cortar('sistema:durante', async () => undefined, () => vi.waitFor(() => { expect(libres('sistema:durante')).toBe(1); }));
  expect(resultado).toMatchObject({ status: 400, codigo: 'archivo_no_valido' });
  expect(libres('sistema:durante')).toBe(2);
});

it('y termina aunque multer no avise: basta el cierre de la respuesta', async () => {
  const req = Object.assign(new PassThrough(), { headers: { 'content-type': 'multipart/form-data; boundary=L', 'content-length': '5000000' } });
  const res = new EventEmitter();
  const subida = conArchivo(req as unknown as Request, res as Response, 'sistema:callado', vi.fn());
  expect(libres('sistema:callado')).toBe(1);
  res.emit('close');
  await expect(Promise.race([subida, new Promise((ok) => { setTimeout(ok, 1000, 'sin terminar'); })])).rejects.toMatchObject({ status: 400 });
  expect(libres('sistema:callado')).toBe(2);
});
