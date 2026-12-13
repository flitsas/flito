import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, MENSAJERO_USER } from '../helpers/auth';

// Bug #15022 — Mi ruta · Recoger licencias · escáner. Sin cámara real: la cámara es un lienzo (captureStream)
// y, salvo en la prueba del lector de respaldo, el BarcodeDetector es falso y devuelve lo que fija la prueba en
// `window.__codigo`. El OCR del número no se descarga (se corta o se cuelga) y el backend está mockeado.
// La LT es SINTÉTICA con la estructura del reverso real (337 caracteres, 24 campos): ningún dato real.

const FOTO = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAA';
const LT_SINTETICA = '90000000001 C.C. 1000000001  PERSONA PRUEBAS DEMO FICTICIOS   CLL 00 # 00 00 ZONA 000 INVENTAD 0  '
  + `${FOTO}  ABC123 ZZZ00000000000001 ZZZ00000000000002 000000000000001 MOD0001 X   DIESEL`;
const NO_LT = 'https://www.ejemplo.gov.co/consulta?codigo=123';
const AVISO_NO_LT = 'Ese código no es de una licencia de tránsito';
const SIN_OCR = 'No se pudo leer el número que empieza por LT. Escríbalo en la lista, en «N.º de LT».';
const LEYENDO = 'Leyendo el número que empieza por LT';
const FUNCIONES = ['logistica.ruta.ver', 'logistica.documento.escanear', 'logistica.recogida.confirmar'];

interface Camara { detector: 'falso' | 'ninguno'; falla?: boolean; png?: string; giro?: number }

/** Contadores del BarcodeDetector falso: llamadas, lecturas en vuelo (y su máximo) y retardo opcional por lectura. */
interface Sondas { __llamadas?: number; __enVuelo?: number; __maxEnVuelo?: number; __lentoMs?: number }

/** Cámara de mentira: un lienzo 1280×720 (fondo de tarjeta y, si llega, el PDF417 de 1000 px, girado `giro` grados). */
async function instalarCamara(page: Page, camara: Camara) {
  await page.addInitScript(({ detector, falla, png, giro }) => {
    const w = window as unknown as Record<string, unknown>;
    const m = window as unknown as Sondas;
    w.__codigo = null;
    if (detector === 'falso') {
      w.BarcodeDetector = class {
        static async getSupportedFormats() { return ['pdf417']; }
        async detect() {
          m.__llamadas = (m.__llamadas ?? 0) + 1;
          m.__enVuelo = (m.__enVuelo ?? 0) + 1;
          m.__maxEnVuelo = Math.max(m.__maxEnVuelo ?? 0, m.__enVuelo);
          if (m.__lentoMs) await new Promise((r) => setTimeout(r, m.__lentoMs));
          m.__enVuelo -= 1;
          const c = w.__codigo as string | null;
          return c ? [{ rawValue: c, boundingBox: new DOMRectReadOnly(140, 260, 1000, 176) }] : [];
        }
      };
    } else {
      delete w.BarcodeDetector;
    }
    const lienzo = document.createElement('canvas');
    lienzo.width = 1280; lienzo.height = 720;
    const ctx = lienzo.getContext('2d')!;
    const img = png ? new Image() : null;
    if (img) img.src = png!;
    const pintar = () => {
      ctx.fillStyle = '#e8e8e8'; ctx.fillRect(0, 0, 1280, 720);
      if (img?.complete && img.naturalWidth) {
        const alto = (img.naturalHeight * 1000) / img.naturalWidth;
        ctx.save();
        ctx.translate(640, 360);
        ctx.rotate((giro * Math.PI) / 180);
        ctx.imageSmoothingEnabled = giro !== 0;
        ctx.drawImage(img, -500, -alto / 2, 1000, alto);
        ctx.restore();
      }
    };
    setInterval(pintar, 100);
    pintar();
    navigator.mediaDevices.getUserMedia = async () => {
      if (falla) throw new DOMException('Permiso denegado', 'NotAllowedError');
      return lienzo.captureStream(10);
    };
  }, { detector: camara.detector, falla: camara.falla ?? false, png: camara.png ?? '', giro: camara.giro ?? 0 });
}

async function preparar(page: Page, camara: Camara, ocr: 'corta' | 'cuelga' = 'corta'): Promise<string[]> {
  const consola: string[] = [];
  page.on('console', (m) => consola.push(m.text()));
  await instalarCamara(page, camara);
  await loginAs(page, MENSAJERO_USER, { funciones: FUNCIONES });
  // El OCR (~4 MB) no se descarga en E2E: o falla al instante o no responde nunca.
  await page.route(/\/tesseract\//, (r) => (ocr === 'corta' ? r.abort() : new Promise<void>(() => {})));
  await page.route(/\/api\/flito\/logistica\/mi-ruta/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entregas: [] }) }));
  await page.route(/\/api\/flito\/logistica\/validar-lt$/, (r) => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ resultado: 'relacionada', organismoCodigo: '11001', companiaNombre: 'Transportes del Norte S.A.S.' }) }));
  await page.route(/\/api\/flito\/logistica\/escanear$/, (r) => {
    const b = r.request().postDataJSON() as Record<string, unknown>;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      resultado: 'recogido', documentoId: 'doc-1', placa: b.placa, organismoCodigo: '11001', companiaNombre: 'Transportes del Norte S.A.S.',
      vin: 'ZZZ00000000000001', numeroLicencia: b.numeroLicencia, propietarioNombre: 'Propietario de Prueba',
    }) });
  });
  await page.goto('/flito/ruta');
  await expect(page.getByRole('heading', { name: 'Mi ruta' })).toBeVisible();
  // Épica #15021 (bloque 2, P1): «Recoger licencias» queda al final de Mi ruta, plegado en «Recoger sin parada».
  await page.getByTestId('recoger-sin-parada').click();
  return consola;
}

const fijarCodigo = (page: Page, codigo: string | null) => page.evaluate((c) => { (window as unknown as Record<string, unknown>).__codigo = c; }, codigo);
const llamadas = (page: Page) => page.evaluate(() => (window as unknown as Sondas).__llamadas ?? 0);

function sinDatosPersonales(consola: string[]) {
  for (const linea of consola) {
    expect(linea).not.toContain('1000000001');
    expect(linea).not.toContain('PERSONA PRUEBAS');
    expect(linea).not.toContain(FOTO.slice(0, 40));
  }
}

/** PDF417 nítido de la LT sintética, con la densidad de la real (13 columnas, ~290 módulos de ancho), como data URL. */
async function pdf417DeLaLt(): Promise<string> {
  const req = createRequire(import.meta.url);
  const { prepareZXingModule, writeBarcode } = await import('zxing-wasm/writer');
  const bin = readFileSync(req.resolve('zxing-wasm/writer/zxing_writer.wasm'));
  await prepareZXingModule({ overrides: { wasmBinary: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer }, fireImmediately: true });
  const sym = await writeBarcode(LT_SINTETICA, { format: 'PDF417', options: 'columns=13', scale: 1, withQuietZones: false });
  expect(sym.error).toBe('');
  return `data:image/png;base64,${Buffer.from(await sym.image!.arrayBuffer()).toString('base64')}`;
}

test.describe('Bug #15022 — escáner de la licencia de tránsito', () => {
  test('un código ajeno avisa y no queda bloqueado; la LT sintética entra con su placa y el ingreso a mano sigue disponible', async ({ page }) => {
    const consola = await preparar(page, { detector: 'falso' });
    await page.getByRole('button', { name: /Escanear licencia/ }).click();
    await expect(page.getByText(/Ubique dentro del recuadro blanco el código de barras/)).toBeVisible();

    // (a) Código que no es de una LT: aviso visible, no cuenta como escaneada.
    await fijarCodigo(page, NO_LT);
    await expect(page.getByRole('alert').filter({ hasText: AVISO_NO_LT })).toBeVisible();
    await expect(page.getByText(/escaneada\(s\)/)).toBeHidden();
    await expect(page.getByRole('button', { name: 'Listo', exact: true })).toBeVisible();
    // Sale del cuadro → el aviso se va; vuelve el MISMO código → avisa otra vez (no quedó en «ya vistos»).
    await fijarCodigo(page, null);
    await expect(page.getByRole('alert').filter({ hasText: AVISO_NO_LT })).toBeHidden({ timeout: 8_000 });
    await fijarCodigo(page, NO_LT);
    await expect(page.getByRole('alert').filter({ hasText: AVISO_NO_LT })).toBeVisible();

    // (b) La LT sintética: se reconoce la placa; sin OCR, entra igual y se avisa con un mensaje claro.
    await fijarCodigo(page, LT_SINTETICA);
    await expect(page.getByRole('status').filter({ hasText: '✓ 1 escaneada(s) · última ABC123' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: SIN_OCR })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: AVISO_NO_LT })).toBeHidden();
    await page.getByRole('button', { name: 'Listo (1)' }).click();

    await expect(page.getByRole('article', { name: 'Licencia ABC123' })).toBeVisible();
    // (c) El ingreso a mano sigue a mano.
    await page.getByRole('button', { name: 'Ingresar a mano' }).click();
    await expect(page.getByRole('dialog', { name: 'Ingresar a mano' })).toBeVisible();
    sinDatosPersonales(consola);
  });

  test('si el lector del número no termina de cargar, hay tiempo límite: la licencia entra y se avisa; sin lecturas, se sugiere qué hacer', async ({ page }) => {
    await page.clock.install();
    await preparar(page, { detector: 'falso' }, 'cuelga');
    await page.getByRole('button', { name: /Escanear licencia/ }).click();
    await expect(page.getByText(/Ubique dentro del recuadro blanco/)).toBeVisible();
    await expect(page.getByText('Abriendo cámara…')).toBeHidden(); // la cámara ya está leyendo

    await page.clock.fastForward(11_000);
    await expect(page.getByText(/¿No lo lee\? Acerque la licencia hasta que el código llene el recuadro/)).toBeVisible();
    await expect(page.getByText(/pulse «Listo» y use «Ingresar a mano»/)).toBeVisible();

    await fijarCodigo(page, LT_SINTETICA);
    await expect(page.getByRole('status').filter({ hasText: LEYENDO })).toBeVisible();
    await page.clock.fastForward(16_000);
    await expect(page.getByRole('status').filter({ hasText: SIN_OCR })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: '✓ 1 escaneada(s) · última ABC123' })).toBeVisible();
    await expect(page.getByText(/¿No lo lee\?/)).toBeHidden();
  });

  test('una lectura a la vez: con un lector lento la siguiente espera a que termine la anterior y la cámara sigue leyendo', async ({ page }) => {
    await preparar(page, { detector: 'falso' });
    await page.evaluate(() => { (window as unknown as Sondas).__lentoMs = 450; });
    await page.getByRole('button', { name: /Escanear licencia/ }).click();
    await expect(page.getByText(/Ubique dentro del recuadro blanco/)).toBeVisible();

    await expect.poll(() => llamadas(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(6);
    expect(await page.evaluate(() => (window as unknown as Sondas).__maxEnVuelo)).toBe(1);
  });

  test('vencido el tiempo límite del número, el lector sigue leyendo y la licencia entregada sigue contada', async ({ page }) => {
    await page.clock.install();
    await preparar(page, { detector: 'falso' }, 'cuelga');
    await page.getByRole('button', { name: /Escanear licencia/ }).click();
    await expect(page.getByText(/Ubique dentro del recuadro blanco/)).toBeVisible();
    await expect(page.getByText('Abriendo cámara…')).toBeHidden(); // la cámara ya está leyendo

    await fijarCodigo(page, LT_SINTETICA);
    await expect(page.getByRole('status').filter({ hasText: LEYENDO })).toBeVisible();
    await page.clock.fastForward(16_000);
    const listo = page.getByRole('button', { name: 'Listo (1)' });
    await expect(listo).toBeVisible();

    const n0 = await llamadas(page);
    await page.clock.fastForward(16_000);
    await page.clock.fastForward(16_000);
    await expect.poll(() => llamadas(page)).toBeGreaterThanOrEqual(n0 + 3);
    await expect(listo).toBeVisible();
  });

  test('sin cámara: aviso claro y el ingreso a mano queda disponible', async ({ page }) => {
    await preparar(page, { detector: 'falso', falla: true });
    await page.getByRole('button', { name: /Escanear licencia/ }).click();
    const alerta = page.getByRole('alert').filter({ hasText: 'No se pudo abrir la cámara' });
    await expect(alerta).toBeVisible();
    await expect(alerta).toContainText('Pulse «Cerrar» e ingrese la licencia con «Ingresar a mano».');
    await page.getByRole('button', { name: 'Cerrar' }).click();
    await page.getByRole('button', { name: 'Ingresar a mano' }).click();
    await expect(page.getByRole('dialog', { name: 'Ingresar a mano' })).toBeVisible();
  });

  for (const giro of [0, 3]) {
    test(`sin BarcodeDetector (Chrome/Edge de escritorio, Safari iOS) el lector de respaldo lee el PDF417 de la LT girado ${giro}°`, async ({ page }) => {
      const consola = await preparar(page, { detector: 'ninguno', png: await pdf417DeLaLt(), giro });
      const wasm = page.waitForRequest(/zxing_reader.*\.wasm/);
      await page.getByRole('button', { name: /Escanear licencia/ }).click();
      await wasm; // el lector de respaldo (zxing-wasm) se cargó: no hay detector nativo
      await expect(page.getByRole('status').filter({ hasText: '✓ 1 escaneada(s) · última ABC123' })).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: 'Listo (1)' }).click();
      await expect(page.getByRole('article', { name: 'Licencia ABC123' })).toBeVisible();
      sinDatosPersonales(consola);
    });
  }
});
