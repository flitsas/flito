import { useState, useEffect, useCallback } from 'react';
import { resolverValidacionVigentePorDocumento, validacionesVigentesPorDocumento } from '@operaciones/shared-types';
import { PDF_WASM_URL, PDF_WORKER_SRC } from '../lib/pdfWorker';
import { COPY_PDF_PROTEGIDO, esPdfProtegido, mensajeErrorPdf } from '../lib/pdf-protegido';
import { flitBtnSecondary } from './flit/flitPageKit';
import GradientButton from './flit/GradientButton';
import { Girador } from './flit/Cargador';
import { etiquetaKit, ETIQUETA_PUNTO_CLS } from './flit/kit/tonos';

/** Respuesta HTTP no exitosa. `message` conserva el texto que el FUR ya mostraba; el aviso usa `status`. */
class ErrorHttpVisor extends Error {
  constructor(readonly status: number) { super(`Error ${status}`); }
}

type RecursoVisor = 'documentos' | 'certificado';

const COPY_ERROR_VISOR: Record<RecursoVisor, { generico: string; noEncontrado: string }> = {
  documentos: {
    generico: 'No pudimos abrir los documentos. Intenta de nuevo en unos minutos.',
    noEncontrado: 'No encontramos los documentos de este trámite. Verifica que siga activo e intenta de nuevo.',
  },
  certificado: {
    generico: 'No pudimos generar la certificación. Intenta de nuevo en unos minutos.',
    noEncontrado: 'Este trámite aún no tiene validaciones de identidad. Cuando las tenga, intenta de nuevo.',
  },
};

/** Copy del aviso: nunca el error crudo del API ni el código de estado. */
function mensajeErrorVisor(recurso: RecursoVisor, err: unknown): string {
  // `fetch` rechaza con TypeError cuando no hay red.
  if (err instanceof TypeError) return 'No pudimos conectarnos. Revisa tu conexión e intenta de nuevo.';
  const status = err instanceof ErrorHttpVisor ? err.status : undefined;
  if (status === 401) return 'Tu sesión terminó. Inicia sesión de nuevo e intenta otra vez.';
  if (status === 403) return 'No tienes permiso para ver esta información. Si la necesitas, pídele acceso a un administrador.';
  if (status === 404) return COPY_ERROR_VISOR[recurso].noEncontrado;
  return COPY_ERROR_VISOR[recurso].generico;
}

function AvisoErrorVisor({ mensaje, onReintentar }: { mensaje: string; onReintentar: () => void }) {
  return (
    <div
      role="alert"
      data-kit="alerta"
      data-tono="danger"
      className="flex flex-col items-start gap-3 rounded-[9px] border border-[color:var(--kit-rojo)] bg-[color:color-mix(in_srgb,var(--kit-rojo)_10%,var(--color-surface-elevated))] p-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-xs font-semibold text-[color:var(--kit-rojo-texto)]">{mensaje}</p>
      <button type="button" onClick={onReintentar} className={`${flitBtnSecondary} shrink-0`}>Reintentar</button>
    </div>
  );
}

interface CedulaCropperProps {
  fotoCedulaFrontal: string | null;
  fotoCedulaReverso: string | null;
  nombre: string;
  tipoDoc: string;
  documento: string;
}

function CedulaCropper({ fotoCedulaFrontal, fotoCedulaReverso, nombre, tipoDoc, documento }: CedulaCropperProps) {
  const [croppedFront, setCroppedFront] = useState<string | null>(null);
  const [croppedBack, setCroppedBack] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const cropImage = useCallback(async (b64: string): Promise<string> => {
    const token = localStorage.getItem('token');
    try {
      const r = await fetch('/api/validacion-identidad/recortar-cedula', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ imagen: b64 }) });
      const data = await r.json();
      if (!data.ok || !data.crop) return b64;
      const { x, y, w, h } = data.crop;
      return await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const sx = (x / 100) * img.width, sy = (y / 100) * img.height, sw = (w / 100) * img.width, sh = (h / 100) * img.height;
          const c = document.createElement('canvas'); c.width = sw; c.height = sh;
          c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
          resolve(c.toDataURL('image/jpeg', 0.92));
        };
        img.onerror = () => resolve(b64); img.src = b64;
      });
    } catch { return b64; }
  }, []);
  useEffect(() => {
    setCroppedFront(null); setCroppedBack(null);
    if (!fotoCedulaFrontal && !fotoCedulaReverso) return;
    setLoading(true);
    Promise.all([fotoCedulaFrontal ? cropImage(fotoCedulaFrontal) : Promise.resolve(null), fotoCedulaReverso ? cropImage(fotoCedulaReverso) : Promise.resolve(null)])
      .then(([f, b]) => { setCroppedFront(f); setCroppedBack(b); }).finally(() => setLoading(false));
  }, [fotoCedulaFrontal, fotoCedulaReverso, cropImage]);
  return (
    <div>
      <div className="mb-3 p-2.5 bg-[color:var(--kit-hover)] rounded-[9px] border border-[color:var(--kit-azul)]">
        <p className="text-xs font-semibold text-[color:var(--color-action)]">{nombre || '—'}</p>
        <p className="text-[10px] text-[color:var(--color-action)] opacity-80">{tipoDoc} {documento}</p>
      </div>
      {loading ? <div className="text-center py-6"><Girador /><p className="text-[10px] text-[color:var(--color-text-tertiary)] mt-2">Recortando...</p></div> : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[{ l: 'DOC. IDENTIDAD — FRENTE', src: croppedFront }, { l: 'DOC. IDENTIDAD — REVERSO', src: croppedBack }].map((f) => (
            <div key={f.l} className="text-center">
              <div className="bg-[color:var(--color-surface)] rounded-[9px] overflow-hidden border border-[color:var(--color-border)]">
                {f.src ? <img src={f.src} alt={f.l} className="w-full h-auto object-contain" /> : <div className="flex items-center justify-center h-28 text-xs text-[color:var(--color-text-tertiary)]">Sin foto</div>}
              </div>
              <p className="text-[11px] font-semibold text-[color:var(--color-text-tertiary)] mt-1 tracking-wide">{f.l}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface IdDocDetail {
  resultado_general?: { motivo?: string };
  comparacion_facial?: { score?: number };
  liveness?: { es_persona_real?: boolean };
}
interface IdDoc {
  id: number;
  estado: string;
  nombre?: string;
  score?: number | null;
  fotoRostro?: string | null;
  fotoCedulaFrontal?: string | null;
  fotoCedulaReverso?: string | null;
  detalle?: IdDocDetail;
  validadoAt?: string;
  ipAddress?: string;
  ciudadGeo?: string;
  tipoDoc?: string;
  documento?: string;
}

// Resolución de "validación vigente" por documento: fuente única en shared-types
// (resolverValidacionVigentePorDocumento / validacionesVigentesPorDocumento), con
// tests. Antes el visor tomaba idDocs[length-1] (la más reciente, a veces un
// reenvío 'enviado' SIN fotos). Ahora se elige por documento + ranking de estado.

interface VehiculoData {
  placa?: string; noPlaca?: string;
  marca?: string; linea?: string; modelo?: string; color?: string;
  claseVehiculo?: string; clase?: string;
  tipoServicio?: string; cilindraje?: string;
  tipoCombustible?: string; combustible?: string;
  tipoCarroceria?: string; carroceria?: string;
  capacidad?: string; ejes?: string;
  numMotor?: string; numChasis?: string; numSerie?: string;
}
interface CompradorData {
  nombre?: string; tipoDoc?: string; documento?: string;
  email?: string; telefono?: string; direccion?: string; ciudad?: string;
}
interface ArchivoData {
  id: number;
  tipo: string;
  originalName?: string;
  mimetype?: string;
}
interface ValidationStatusData {
  estado?: string;
  score?: number;
}

interface Props {
  tramiteId: number;
  vehiculo: VehiculoData;
  comprador: CompradorData;
  vin: string;
  archivos: ArchivoData[];
  validationStatus: ValidationStatusData | null;
  emailSent: boolean;
  orgTransito?: { nombre: string; ciudad: string; codigo: string };
  /** TRAM-TRASPASO-F5: ajusta título y prefijo de radicado del visor (MI- vs TD-). */
  variant?: 'matricula' | 'traspaso';
}

type MainTab = 'vehiculo' | 'comprador' | 'documentos';
type DocTab = 'fur' | 'docs' | 'cedula' | 'identidad' | 'certificacion';

export default function ExpedienteVisor({ tramiteId, vehiculo, comprador, vin, archivos, validationStatus, emailSent, orgTransito, variant = 'matricula' }: Props) {
  const esTraspaso = variant === 'traspaso';
  const tituloTramite = esTraspaso ? 'Traspaso de propiedad' : 'Matrícula inicial';
  const radicadoVisor = `${esTraspaso ? 'TD' : 'MI'}-${String(tramiteId).padStart(4, '0')}`;
  const [mainTab, setMainTab] = useState<MainTab>('vehiculo');
  const [docTab, setDocTab] = useState<DocTab>('fur');
  const [furPages, setFurPages] = useState<string[]>([]);
  const [furBlobUrl, setFurBlobUrl] = useState<string | null>(null);
  const [furLoading, setFurLoading] = useState(false);
  const [furError, setFurError] = useState('');
  const [certPages, setCertPages] = useState<string[]>([]);
  const [certBlobUrl, setCertBlobUrl] = useState<string | null>(null);
  const [certLoading, setCertLoading] = useState(false);
  const [certError, setCertError] = useState('');
  const [idDocsError, setIdDocsError] = useState('');
  const [selectedDoc, setSelectedDoc] = useState<number | null>(null);
  const [docPages, setDocPages] = useState<string[]>([]);
  // BUG #14569: un PDF cifrado no se rasteriza; se dice por qué en vez de «Sin vista previa».
  const [docProtegido, setDocProtegido] = useState(false);
  const [docLoading, setDocLoading] = useState(false);
  const [idDocs, setIdDocs] = useState<IdDoc[] | null>(null);
  const [idDocsLoading, setIdDocsLoading] = useState(false);

  useEffect(() => () => { if (furBlobUrl) URL.revokeObjectURL(furBlobUrl); }, [furBlobUrl]);
  useEffect(() => () => { if (certBlobUrl) URL.revokeObjectURL(certBlobUrl); }, [certBlobUrl]);

  const loadIdDocs = async () => {
    setIdDocsLoading(true); setIdDocsError('');
    try {
      const token = localStorage.getItem('token');
      const r = await fetch(`/api/validacion-identidad/documentos/${tramiteId}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!r.ok) throw new ErrorHttpVisor(r.status);
      const d = await r.json();
      if (d.ok) setIdDocs(d.documentos || []);
      else setIdDocsError(mensajeErrorVisor('documentos', undefined));
    } catch (e) { setIdDocsError(mensajeErrorVisor('documentos', e)); }
    finally { setIdDocsLoading(false); }
  };

  useEffect(() => {
    if (!selectedDoc) { setDocPages([]); return; }
    const doc = archivos.find((a) => a.id === selectedDoc); if (!doc) return;
    const isPdf = doc.mimetype === 'application/pdf' || doc.originalName?.endsWith('.pdf');
    const isImage = doc.mimetype?.startsWith('image/');
    const token = localStorage.getItem('token');
    const url = `/api/tramites/${tramiteId}/documentos/${doc.id}/archivo`;
    setDocLoading(true); setDocPages([]); setDocProtegido(false);
    if (isPdf) {
      fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} }).then(r => r.arrayBuffer()).then(async (buf) => {
        // El worker lo emite el bundler desde `node_modules` (HU #11775): misma versión que la API
        // por construcción y con hash de contenido. Ver `src/lib/pdfWorker.ts`. Aplica a LOS DOS
        // `GlobalWorkerOptions` del archivo.
        const pdfjsLib = await import('pdfjs-dist'); pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
        // pdfjs-dist v6 corrige CVE-2024-4367 (GHSA-wgrm-67xf-hhpq, CVSS 8.8) EN LA LIBRERÍA: ya no
        // compila los glifos con `new Function(...)`. La opción `isEvalSupported` que había aquí como
        // workaround del advisory ya no existe en v6 (0 coincidencias en `build/pdf.mjs`, y no está en
        // `DocumentInitParameters`), así que pasarla sería seguridad aparente. No la vuelvas a añadir.
        // Aplica a LAS DOS llamadas del archivo.
        const pdf = await pdfjsLib.getDocument({ data: buf, wasmUrl: PDF_WASM_URL }).promise; const pngs: string[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const pg = await pdf.getPage(i); const vp = pg.getViewport({ scale: 2.0 });
          const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
          await pg.render({ canvas: c, viewport: vp }).promise;
          pngs.push(c.toDataURL('image/png'));
        }
        setDocPages(pngs);
      }).catch((e) => { setDocPages([]); setDocProtegido(esPdfProtegido(e)); }).finally(() => setDocLoading(false));
    } else if (isImage) { setDocPages([url]); setDocLoading(false); } else { setDocLoading(false); }
  }, [selectedDoc, tramiteId, archivos]);

  const v = vehiculo || {};
  const placa = v.placa || v.noPlaca || '';

  const renderPdf = async (url: string, bodyData: Record<string, unknown>) => {
    const token = localStorage.getItem('token');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(bodyData) });
    if (!res.ok) throw new ErrorHttpVisor(res.status);
    const buf = await res.arrayBuffer(); const blob = new Blob([buf], { type: 'application/pdf' });
    const pdfjsLib = await import('pdfjs-dist'); pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
    // CVE-2024-4367 — lo corrige la propia v6; ver la nota del `getDocument` de arriba.
    const pdf = await pdfjsLib.getDocument({ data: buf.slice(0), wasmUrl: PDF_WASM_URL }).promise; const pngs: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const pg = await pdf.getPage(i); const vp = pg.getViewport({ scale: 2.0 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await pg.render({ canvas: c, viewport: vp }).promise;
      pngs.push(c.toDataURL('image/png'));
    }
    return { pages: pngs, blobUrl: URL.createObjectURL(blob) };
  };

  const cargarFur = async () => {
    if (furLoading) return; setFurLoading(true); setFurError(''); setFurPages([]);
    try {
      const r = await renderPdf(`/api/tramites/${tramiteId}/generar-fur`, { orgNombre: orgTransito?.nombre || '', orgCiudad: orgTransito?.ciudad || '', orgCodigo: orgTransito?.codigo || '' });
      setFurBlobUrl(r.blobUrl); setFurPages(r.pages);
    } catch (e) {
      // BUG #14569: el `message` de pdf.js («No password given») no llega a la pantalla; el error
      // HTTP del API con su frase sí, como antes.
      setFurError(mensajeErrorPdf(e, () => (e instanceof Error ? e.message : 'No pudimos cargar el FUR. Intenta de nuevo.')));
    }
    finally { setFurLoading(false); }
  };
  const cargarCert = async () => {
    if (certLoading) return; setCertLoading(true); setCertError(''); setCertPages([]);
    try {
      const r = await renderPdf(`/api/validacion-identidad/certificado/${tramiteId}`, { placa: placa || vin, vehiculo: `${v.marca || ''} ${v.linea || ''} ${v.modelo || ''}`.trim(), orgNombre: orgTransito?.nombre || '' });
      setCertBlobUrl(r.blobUrl); setCertPages(r.pages);
    } catch (e) { setCertError(mensajeErrorPdf(e, () => mensajeErrorVisor('certificado', e))); }
    finally { setCertLoading(false); }
  };
  const download = (url: string, name: string) => { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); };

  const valId = validationStatus;
  const fecha = new Date().toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });

  const mainTabs: { key: MainTab; label: string; d: string }[] = [
    { key: 'vehiculo', label: 'Vehículo', d: 'M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-2.688M2.25 14.25l3.366-5.481A1.398 1.398 0 017 8.25h2.25M15 12a3 3 0 11-6 0 3 3 0 016 0z' },
    { key: 'comprador', label: 'Comprador', d: 'M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z' },
    { key: 'documentos', label: 'Documentos', d: 'M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z' },
  ];
  const docTabs: { key: DocTab; label: string }[] = [
    { key: 'fur', label: 'FUR' }, { key: 'docs', label: 'Documentos' }, { key: 'cedula', label: 'Doc. identidad' }, { key: 'identidad', label: 'Validación' }, { key: 'certificacion', label: 'Certificación' },
  ];

  const D = ({ label, value }: { label: string; value: string | undefined }) => (
    <div>
      <p className="text-[10px] sm:text-xs font-semibold text-[color:var(--color-text-tertiary)] uppercase tracking-[0.3em]">{label}</p>
      <p className="text-xs sm:text-sm font-medium text-[color:var(--color-text-primary)] break-words">{value || '—'}</p>
    </div>
  );

  const PdfToolbar = ({ loading: ld, pages, blobUrl, onLoad, onDownload, label }: { loading: boolean; pages: string[]; blobUrl: string | null; onLoad: () => void; onDownload: () => void; label: string }) => (
    <div className="px-3 py-2 bg-[color:var(--kit-tinta-fija)] flex flex-wrap items-center gap-2">
      <GradientButton onClick={onLoad} disabled={ld} size="sm">
        {ld ? 'Generando...' : pages.length > 0 ? 'Regenerar' : label}
      </GradientButton>
      {blobUrl && <>
        <GradientButton onClick={onDownload} variant="secondary" size="sm">Descargar</GradientButton>
        <GradientButton onClick={() => window.open(blobUrl, '_blank')} variant="secondary" size="sm">Abrir</GradientButton>
      </>}
      <span className="text-xs text-[color:var(--kit-sobre-relleno)] opacity-80 ml-auto">{ld ? 'generando...' : pages.length > 0 ? `${pages.length} pág.` : ''}</span>
    </div>
  );

  const PdfPages = ({ pages, loading: ld, error: err, msg }: { pages: string[]; loading: boolean; error?: string; msg: string }) => (
    <div className="p-2 sm:p-3 bg-[color:var(--color-surface)]">
      {err && <div className="mono px-3 py-2 border border-[color:var(--kit-rojo)] bg-[color:color-mix(in_srgb,var(--kit-rojo)_10%,var(--color-surface-elevated))] text-[color:var(--kit-rojo-texto)] text-xs mb-2 rounded-[9px]">{err}</div>}
      {pages.length > 0 ? <div className="flex flex-col items-center gap-3">{pages.map((p, i) => <div key={i} className="bg-[color:var(--color-surface-elevated)] rounded-[9px] overflow-hidden w-full"><img src={p} alt={`P${i + 1}`} className="block w-full h-auto" /></div>)}</div>
        : ld ? <div className="text-center py-8"><Girador /></div>
          : <div className="text-center py-8 text-[color:var(--color-text-tertiary)] text-xs">{msg}</div>}
    </div>
  );

  return (
    <div>
      <div className="rounded-t-[9px] px-3 py-3 sm:px-5 sm:py-4 bg-[color:var(--kit-tinta-fija)]">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-[9px] bg-[color:color-mix(in_srgb,var(--kit-sobre-relleno)_12%,transparent)] flex items-center justify-center flex-shrink-0">
            <svg className="w-5 h-5 sm:w-6 sm:h-6 text-white/80" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" /></svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] sm:text-xs font-semibold text-[color:var(--kit-sobre-relleno)] opacity-80 uppercase tracking-[0.2em]">Expediente digital · Res. 17145/2023</p>
            <h2 className="text-sm sm:text-base font-semibold text-white leading-tight">{tituloTramite}</h2>
          </div>
        </div>
        <div className="flex items-center gap-1.5 mt-3 flex-wrap">
          <span className="px-2 py-1 rounded-full bg-[color:color-mix(in_srgb,var(--kit-sobre-relleno)_12%,transparent)] text-[11px] sm:text-xs font-medium text-white/90">{radicadoVisor}</span>
          <span className="px-2 py-1 rounded-full bg-[color:color-mix(in_srgb,var(--kit-sobre-relleno)_12%,transparent)] text-[11px] sm:text-xs font-medium text-white/90 mono">{placa || 'SIN PLACA'}</span>
          <span className="px-2 py-1 rounded-full bg-[color:color-mix(in_srgb,var(--kit-sobre-relleno)_12%,transparent)] text-[11px] sm:text-xs font-medium text-white/90">{fecha}</span>
          <span {...etiquetaKit('ok')}><span className={ETIQUETA_PUNTO_CLS} aria-hidden="true" />EN PROCESO</span>
        </div>
      </div>

      <div className="flex bg-[color:var(--color-surface-elevated)] border-b border-[color:var(--color-border)]">
        {mainTabs.map((t) => (
          <button key={t.key} onClick={() => setMainTab(t.key)}
            className={`flex-1 sm:flex-none flex items-center justify-center sm:justify-start gap-1.5 px-3 sm:px-5 py-3 text-[11px] sm:text-sm font-semibold border-b-2 transition-colors ${mainTab === t.key ? 'border-[color:var(--kit-azul)] text-[color:var(--color-action)]' : 'border-transparent text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)]'}`}>
            <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d={t.d} /></svg>
            <span className="hidden sm:inline">{t.label}</span>
          </button>
        ))}
      </div>

      {mainTab === 'vehiculo' && (
        <div className="bg-[color:var(--color-surface-elevated)] rounded-b-[9px] border border-t-0 border-[color:var(--color-border)] p-3 sm:p-5">
          <div className="rounded-[9px] p-3 sm:p-4 mb-4 border border-[color:var(--color-border)] bg-[color:var(--color-surface)]">
            <div className="flex items-center gap-3 sm:gap-5">
              <div className="bg-[color:var(--color-surface-elevated)] rounded-[9px] px-3 py-2 sm:px-5 sm:py-3 border-2 border-[color:var(--color-text-primary)] flex-shrink-0">
                <p className="text-[8px] sm:text-[10px] font-semibold text-center text-[color:var(--color-text-secondary)] tracking-[0.3em]">REPÚBLICA DE COLOMBIA</p>
                <p className="text-xl sm:text-3xl font-semibold text-[color:var(--color-text-primary)] tracking-[0.15em] sm:tracking-[0.2em] text-center">{placa || 'NUEVA'}</p>
              </div>
              <div className="text-[color:var(--color-text-primary)] min-w-0">
                <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-[0.3em] opacity-80">{v.marca || '—'}</p>
                <p className="text-base sm:text-xl font-semibold truncate">{v.linea || '—'}</p>
                <p className="text-[10px] sm:text-sm font-medium opacity-90">Modelo {v.modelo || '—'} · {v.color || '—'}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 mb-2"><div className="w-1 h-4 rounded-full bg-[color:var(--kit-azul)]" /><h4 className="text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] uppercase tracking-[0.2em]">Especificaciones técnicas</h4></div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-[color:var(--color-surface)] rounded-[9px] border border-[color:var(--color-border)] mb-4">
            <D label="Clase" value={v.claseVehiculo || v.clase} />
            <D label="Servicio" value={v.tipoServicio || 'Particular'} />
            <D label="Cilindraje" value={v.cilindraje ? `${v.cilindraje} cc` : ''} />
            <D label="Combustible" value={v.tipoCombustible || v.combustible} />
            <D label="Carrocería" value={v.tipoCarroceria || v.carroceria} />
            <D label="Capacidad" value={v.capacidad} />
            <D label="Ejes" value={v.ejes} />
            <D label="Estado" value="ACTIVO" />
          </div>

          <div className="flex items-center gap-2 mb-2"><div className="w-1 h-4 rounded-full bg-[color:var(--kit-azul)]" /><h4 className="text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] uppercase tracking-[0.2em]">Identificación interna</h4></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-[color:var(--color-surface)] rounded-[9px] border border-[color:var(--color-border)]">
            <D label="VIN" value={vin} />
            <D label="N. Motor" value={v.numMotor} />
            <D label="N. Chasis" value={v.numChasis} />
            <D label="N. Serie" value={v.numSerie} />
          </div>
        </div>
      )}

      {mainTab === 'comprador' && (
        <div className="bg-[color:var(--color-surface-elevated)] rounded-b-[9px] border border-t-0 border-[color:var(--color-border)] p-3 sm:p-5">
          <div className="flex items-center gap-2 mb-2"><div className="w-1 h-4 rounded-full bg-[color:var(--kit-azul)]" /><h4 className="text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] uppercase tracking-[0.2em]">Datos del comprador</h4></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-[color:var(--color-surface)] rounded-[9px] border border-[color:var(--color-border)] mb-4">
            <D label="Nombre" value={comprador?.nombre} />
            <D label="Tipo doc" value={comprador?.tipoDoc || 'CC'} />
            <D label="Número" value={comprador?.documento} />
            <D label="Email" value={comprador?.email} />
            <D label="Teléfono" value={comprador?.telefono} />
            <D label="Dirección" value={comprador?.direccion} />
            <D label="Ciudad" value={comprador?.ciudad} />
          </div>

          <div className="flex items-center gap-2 mb-2"><div className="w-1 h-4 rounded-full bg-[color:var(--kit-azul)]" /><h4 className="text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] uppercase tracking-[0.2em]">Validación de identidad</h4></div>
          <div className="p-3 bg-[color:var(--color-surface)] rounded-[9px] border border-[color:var(--color-border)] mb-4">
            <div className="flex items-center gap-3">
              {valId?.estado === 'aprobado' ? (<><div className="w-8 h-8 rounded-full bg-[color:color-mix(in_srgb,var(--kit-verde)_12%,transparent)] flex items-center justify-center flex-shrink-0"><svg className="w-4 h-4 text-[color:var(--kit-verde-texto)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg></div><div><p className="text-xs font-semibold text-[color:var(--kit-verde-texto)]">Validada</p><p className="text-[10px] text-[color:var(--color-text-tertiary)]">Score: {valId.score}/100</p></div></>)
                : valId?.estado === 'rechazado' ? (<><div className="w-8 h-8 rounded-full bg-[color:color-mix(in_srgb,var(--kit-rojo)_12%,transparent)] flex items-center justify-center flex-shrink-0"><svg className="w-4 h-4 text-[color:var(--kit-rojo-texto)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h-14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126z" /></svg></div><div><p className="text-xs font-semibold text-[color:var(--kit-rojo-texto)]">Rechazada</p></div></>)
                  : emailSent ? (<><div className="w-8 h-8 rounded-full bg-[color:color-mix(in_srgb,var(--kit-naranja)_12%,transparent)] flex items-center justify-center flex-shrink-0"><svg className="w-4 h-4 text-[color:var(--kit-naranja-texto)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg></div><div><p className="text-xs font-semibold text-[color:var(--kit-naranja-texto)]">Pendiente</p><p className="text-[10px] text-[color:var(--color-text-tertiary)]">Enlace enviado</p></div></>)
                    : (<><div className="w-8 h-8 rounded-full bg-[color:var(--color-surface)] flex items-center justify-center flex-shrink-0"><svg className="w-4 h-4 text-[color:var(--color-text-tertiary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M15 12H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg></div><div><p className="text-xs font-semibold text-[color:var(--color-text-tertiary)]">Sin validación</p></div></>)}
            </div>
          </div>

          {orgTransito?.nombre && (<>
            <div className="flex items-center gap-2 mb-2"><div className="w-1 h-4 rounded-full bg-[color:var(--kit-azul)]" /><h4 className="text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] uppercase tracking-[0.2em]">Organismo de tránsito</h4></div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-[color:var(--color-surface)] rounded-[9px] border border-[color:var(--color-border)]">
              <D label="Nombre" value={orgTransito.nombre} />
              <D label="Ciudad" value={orgTransito.ciudad} />
              <D label="Código" value={orgTransito.codigo} />
            </div>
          </>)}
        </div>
      )}

      {mainTab === 'documentos' && (
        <div className="bg-[color:var(--color-surface-elevated)] rounded-b-[9px] border border-t-0 border-[color:var(--color-border)]">
          <div className="flex overflow-x-auto border-b border-[color:var(--color-border)] px-1 -mb-px">
            {docTabs.map((t) => (
              <button key={t.key} onClick={() => setDocTab(t.key)}
                className={`px-3 py-2.5 text-[10px] sm:text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${docTab === t.key ? 'border-[color:var(--kit-azul)] text-[color:var(--color-action)]' : 'border-transparent text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)]'}`}>
                {t.label}
              </button>
            ))}
          </div>

          {docTab === 'fur' && (
            <div className="bg-[color:var(--kit-tinta-fija)] rounded-b-[9px] overflow-hidden">
              <PdfToolbar loading={furLoading} pages={furPages} blobUrl={furBlobUrl} onLoad={cargarFur} onDownload={() => download(furBlobUrl!, `FUR_${placa || 'vehiculo'}.pdf`)} label="Cargar FUR" />
              <PdfPages pages={furPages} loading={furLoading} error={furError} msg="Haz clic en Cargar FUR" />
            </div>
          )}

          {docTab === 'docs' && (
            <div className="p-3 sm:p-4">
              {archivos.length > 0 ? (<div>
                <div className="flex gap-1 flex-wrap mb-3">
                  {archivos.map((a) => (
                    <button key={a.id} onClick={() => setSelectedDoc(selectedDoc === a.id ? null : a.id)}
                      className={`px-2.5 py-1 rounded-full text-[10px] sm:text-xs font-semibold capitalize transition-colors border ${selectedDoc === a.id ? 'border-[color:var(--kit-azul)] bg-[color:var(--kit-hover)] text-[color:var(--color-action)]' : 'border-[color:var(--color-border)] bg-[color:var(--color-surface-elevated)] text-[color:var(--color-text-secondary)] hover:bg-[color:var(--kit-hover)]'}`}>
                      {a.tipo}
                    </button>
                  ))}
                </div>
                {selectedDoc && (() => {
                  const doc = archivos.find((a) => a.id === selectedDoc); if (!doc) return null;
                  const isPdf = doc.mimetype === 'application/pdf' || doc.originalName?.endsWith('.pdf');
                  return (<div className="rounded-[9px] border border-[color:var(--color-border)] overflow-hidden">
                    <div className="px-3 py-2.5 bg-[color:var(--color-surface)] border-b border-[color:var(--color-border)]"><p className="text-xs font-semibold text-[color:var(--color-text-primary)] capitalize">{doc.tipo}</p><p className="text-[10px] text-[color:var(--color-text-tertiary)]">{doc.originalName}</p></div>
                    <div className={isPdf ? 'bg-[color:var(--color-surface)]' : 'bg-[color:var(--color-surface)]'}>
                      {docLoading ? <div className="text-center py-8"><Girador /></div>
                        : docPages.length > 0 ? <div className="p-2 sm:p-3 flex flex-col items-center gap-2">{docPages.map((s, i) => <div key={i} className="bg-[color:var(--color-surface-elevated)] rounded-[9px] overflow-hidden w-full"><img src={s} alt="" className="block w-full h-auto" /></div>)}</div>
                          : <div className="text-center py-6 px-3 text-xs text-[color:var(--color-text-tertiary)]">{docProtegido ? `${COPY_PDF_PROTEGIDO}.` : 'Sin vista previa'}</div>}
                    </div>
                  </div>);
                })()}
                {!selectedDoc && (<div className="space-y-1.5">{archivos.map((a) => (
                  <div key={a.id} className="flex items-center gap-2.5 p-2 bg-[color:var(--color-surface)] rounded-[9px] border border-[color:var(--color-border)] cursor-pointer hover:bg-[color:var(--kit-hover)] transition-colors" onClick={() => setSelectedDoc(a.id)}>
                    <div className="w-7 h-7 rounded-[9px] bg-[color:color-mix(in_srgb,var(--kit-verde)_12%,transparent)] flex items-center justify-center flex-shrink-0"><svg className="w-3 h-3 text-[color:var(--kit-verde-texto)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg></div>
                    <div className="flex-1 min-w-0"><p className="text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] capitalize truncate">{a.tipo}</p><p className="text-[10px] text-[color:var(--color-text-tertiary)] truncate">{a.originalName}</p></div>
                    <svg className="w-3.5 h-3.5 text-[color:var(--color-text-tertiary)] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
                  </div>
                ))}</div>)}
              </div>) : (<p className="text-xs text-[color:var(--color-text-tertiary)] text-center py-6">No se han cargado documentos</p>)}
            </div>
          )}

          {docTab === 'cedula' && (
            <div className="p-3 sm:p-4">
              {!idDocs && !idDocsLoading && idDocsError ? <AvisoErrorVisor mensaje={idDocsError} onReintentar={loadIdDocs} />
                : !idDocs && !idDocsLoading ? <div className="text-center py-5"><GradientButton onClick={loadIdDocs}>Cargar documento de identidad</GradientButton></div>
                : idDocsLoading ? <div className="text-center py-6"><Girador /></div>
                  : idDocs && idDocs.length === 0 ? <p className="text-xs text-[color:var(--color-text-tertiary)] text-center py-5">{emailSent ? 'Pendiente' : 'Sin validación'}</p>
                    : idDocs && idDocs.length > 0 ? (() => {
                      const last = resolverValidacionVigentePorDocumento(idDocs, comprador?.documento);
                      if (!last) return <p className="text-xs text-[color:var(--color-text-tertiary)] text-center py-5">Sin validación del comprador actual</p>;
                      return <CedulaCropper fotoCedulaFrontal={last.fotoCedulaFrontal ?? null} fotoCedulaReverso={last.fotoCedulaReverso ?? null} nombre={last.nombre ?? ''} tipoDoc={last.tipoDoc ?? ''} documento={last.documento ?? ''} />;
                    })() : null}
            </div>
          )}

          {docTab === 'identidad' && (
            <div className="p-3 sm:p-4">
              {!idDocs && !idDocsLoading && idDocsError ? <AvisoErrorVisor mensaje={idDocsError} onReintentar={loadIdDocs} />
                : !idDocs && !idDocsLoading ? <div className="text-center py-5"><GradientButton onClick={loadIdDocs}>Cargar validación</GradientButton></div>
                : idDocsLoading ? <div className="text-center py-6"><Girador /></div>
                  : idDocs && idDocs.length === 0 ? <p className="text-xs text-[color:var(--color-text-tertiary)] text-center py-5">{emailSent ? 'Pendiente' : 'Sin validación'}</p>
                    : idDocs && idDocs.length > 0 ? (() => {
                      const vigentes = validacionesVigentesPorDocumento(idDocs, { documento: comprador?.documento, soloDocumento: !esTraspaso });
                      if (vigentes.length === 0) return <p className="text-xs text-[color:var(--color-text-tertiary)] text-center py-5">Sin validación del comprador actual</p>;
                      return vigentes.map((d) => {
                      const ok = d.estado === 'aprobado'; const det = d.detalle || {};
                      return (
                        <div key={d.id} className={`rounded-[9px] border overflow-hidden mb-3 ${ok ? 'border-[color:var(--kit-verde)]' : 'border-[color:var(--kit-rojo)]'}`}>
                          <div className={`px-3 py-2.5 ${ok ? 'bg-[color:color-mix(in_srgb,var(--kit-verde)_10%,var(--color-surface-elevated))]' : 'bg-[color:color-mix(in_srgb,var(--kit-rojo)_10%,var(--color-surface-elevated))]'}`}>
                            <div className="flex items-center justify-between">
                              <div><p className="text-[11px] font-semibold uppercase opacity-80 text-[color:var(--color-text-primary)]">COMPRADOR</p><p className="text-xs font-semibold text-[color:var(--color-text-primary)]">{d.nombre || '—'}</p></div>
                              <div className="text-right"><span {...etiquetaKit(ok ? 'ok' : 'danger')}><span className={ETIQUETA_PUNTO_CLS} aria-hidden="true" />{ok ? 'APROBADO' : 'RECHAZADO'}</span>{d.score != null && <p className="text-sm font-semibold mt-0.5 text-[color:var(--color-text-primary)]">{d.score}/100</p>}</div>
                            </div>
                          </div>
                          <div className="p-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
                              {[{ l: 'SELFIE', src: d.fotoRostro }, { l: 'FRENTE', src: d.fotoCedulaFrontal }, { l: 'REVERSO', src: d.fotoCedulaReverso }].map((f) => (
                                <div key={f.l} className="text-center"><div className="aspect-[3/4] bg-[color:var(--color-surface)] rounded-[9px] overflow-hidden border border-[color:var(--color-border)]">{f.src ? <img src={f.src} alt={f.l} className="w-full h-full object-cover" /> : <div className="flex items-center justify-center h-full text-[11px] text-[color:var(--color-text-tertiary)]">Sin foto</div>}</div><p className="text-[11px] font-semibold text-[color:var(--color-text-tertiary)] mt-0.5">{f.l}</p></div>
                              ))}
                            </div>
                            {det.resultado_general && (
                              <div className="bg-[color:var(--color-surface)] rounded-[9px] p-2 text-[10px] space-y-0.5 mb-2">
                                <p className="font-semibold text-[color:var(--color-text-primary)] text-[11px] uppercase">Resultado forense</p>
                                {det.comparacion_facial && <div><span className="text-[color:var(--color-text-tertiary)]">Facial: </span><span className={`font-semibold ${(det.comparacion_facial.score || 0) >= 60 ? 'text-[color:var(--kit-verde-texto)]' : 'text-[color:var(--kit-rojo-texto)]'}`}>{det.comparacion_facial.score}/100</span></div>}
                                {det.liveness && <div><span className="text-[color:var(--color-text-tertiary)]">Persona real: </span><span className={`font-semibold ${det.liveness.es_persona_real ? 'text-[color:var(--kit-verde-texto)]' : 'text-[color:var(--kit-rojo-texto)]'}`}>{det.liveness.es_persona_real ? 'Sí' : 'No'}</span></div>}
                                <div><span className="text-[color:var(--color-text-tertiary)]">Motivo: </span><span className="font-medium text-[color:var(--color-text-primary)]">{det.resultado_general.motivo}</span></div>
                              </div>
                            )}
                            <div className="bg-[color:var(--color-surface)] rounded-[9px] p-2 text-[11px] text-[color:var(--color-text-tertiary)] space-y-0.5">
                              {d.validadoAt && <div><strong className="text-[color:var(--color-text-secondary)]">Validado:</strong> {new Date(d.validadoAt).toLocaleString('es-CO')}</div>}
                              {d.ipAddress && <div><strong className="text-[color:var(--color-text-secondary)]">IP:</strong> {d.ipAddress}</div>}
                              {d.ciudadGeo && <div><strong className="text-[color:var(--color-text-secondary)]">Ubicación:</strong> {d.ciudadGeo}</div>}
                            </div>
                          </div>
                        </div>
                      );
                    });
                    })() : null}
            </div>
          )}

          {docTab === 'certificacion' && (
            <div className="bg-[color:var(--kit-tinta-fija)] rounded-b-[9px] overflow-hidden">
              <PdfToolbar loading={certLoading} pages={certPages} blobUrl={certBlobUrl} onLoad={cargarCert} onDownload={() => download(certBlobUrl!, `Cert_${placa || 'vehiculo'}.pdf`)} label="Generar" />
              {certError
                ? <div className="p-2 sm:p-3 bg-[color:var(--color-surface)]"><AvisoErrorVisor mensaje={certError} onReintentar={cargarCert} /></div>
                : <PdfPages pages={certPages} loading={certLoading} msg="Haz clic en Generar" />}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between mt-1 px-1"><p className="text-[11px] text-[color:var(--color-text-tertiary)]">Expediente digital · FLIT Operaciones</p></div>
    </div>
  );
}
