// API simulada de los tickets de soporte (Épica #15202): `/api/flito/tickets`, con estado en memoria y la misma concurrencia por
// `version` del servidor. Personas, correos y placas son ficticios.
import type { Page, Route } from '@playwright/test';
import type {
  BuscarTicketsBody, CambiarEstadoTicketBody, ClasificarTicketBody, CrearTicketConsolaBody, ReabrirTicketBody, TicketAsignableOpcionDto, TicketDetalleDto,
  TicketEventoDto, TicketFilaDto, TicketOpcionesDto, TicketsPaginaDto, VistaCorreoTicketBody,
} from '@operaciones/shared-types';
import { ADMIN_USER } from './auth';

export const VER = 'tickets.consola.ver';
export const CREAR = 'tickets.consola.crear';
export const OPERAR = 'tickets.gestion.operar';
export const RESOLVER = 'tickets.gestion.resolver';
export const EQUIPO = [VER, CREAR, OPERAR, RESOLVER, 'perfil.datos.ver'];
/** Una persona del equipo de soporte: sin rol especial, solo la página y sus funciones. */
export const agente = (funciones: string[] = EQUIPO) => ({ ...ADMIN_USER, id: 77, name: 'Marta Prueba', email: 'marta.prueba@correo.test', role: 'auditor' as const, allowedPages: ['flito_tickets'], funciones });

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString();
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (codigo: string, status = 409, extra: object = {}) => json({ error: 'Texto técnico que no debe verse.', codigo, ...extra }, status);

const cat = (n: number, nombre: string) => ({ id: uuid(n), codigo: nombre.toLowerCase(), nombre, orden: n, activo: true });
export const OPCIONES: TicketOpcionesDto = {
  sistemas: [
    { id: uuid(1), codigo: 'flit2', nombre: 'FLIT 2', esCanal: false, activo: true },
    { id: uuid(2), codigo: 'quala', nombre: 'Quala', esCanal: false, activo: true },
    { id: uuid(3), codigo: 'ayuda', nombre: 'Centro de ayuda', esCanal: true, activo: true },
  ],
  tipos: [cat(11, 'Error'), cat(12, 'Consulta')],
  areas: [cat(21, 'Tecnología'), cat(22, 'Operaciones')],
  prioridades: [
    { codigo: 'alta', nombre: 'Alta', orden: 1, horasAns: 8, porDefecto: false, activa: true },
    { codigo: 'media', nombre: 'Media', orden: 2, horasAns: 24, porDefecto: true, activa: true },
    { codigo: 'baja', nombre: 'Baja', orden: 3, horasAns: 72, porDefecto: false, activa: true },
  ],
};
const MODULOS = [
  { id: uuid(31), padreId: null, nombre: 'Documentos' }, { id: uuid(32), padreId: uuid(31), nombre: 'Descargas' }, { id: uuid(33), padreId: null, nombre: 'Pagos' },
];
export const YO: TicketAsignableOpcionDto = { id: uuid(41), nombre: 'Marta Prueba', sector: 'Operaciones', acceso: 'con_acceso', abiertos: 3 };
export const JULIAN: TicketAsignableOpcionDto = { id: uuid(42), nombre: 'Julián Ejemplo', sector: 'Tecnología', acceso: 'con_acceso', abiertos: 1 };
export const OSCAR: TicketAsignableOpcionDto = { id: uuid(43), nombre: 'Óscar Muestra', sector: 'Proveedor externo', acceso: 'sin_cuenta', abiertos: 0 };
const PERSONAS = [YO, JULIAN, OSCAR];

const resp = (p: TicketAsignableOpcionDto) => ({ id: p.id, nombre: p.nombre, activo: true, acceso: p.acceso });
const bloqueDe = (t: Omit<TicketDetalleDto, 'bloque'>) => (t.estado === 'resuelto' ? 'resuelto' : !t.responsable?.activo ? 'sin_tomar' : t.estado === 'en_espera' ? 'en_espera' : 'en_curso');

export function ticket(numero: number, extra: Partial<TicketDetalleDto> = {}): TicketDetalleDto {
  const t: Omit<TicketDetalleDto, 'bloque'> = {
    id: uuid(numero), numero, titulo: 'No puedo descargar el SOAT', estado: 'nuevo', motivoEspera: null, prioridad: 'media', sistema: { id: uuid(1), nombre: 'FLIT 2' },
    modulo: { id: uuid(31), nombre: 'Documentos' }, submodulo: null, tipo: { id: uuid(11), nombre: 'Error' }, area: { id: uuid(21), nombre: 'Tecnología' },
    responsable: null, version: 1, creadoEn: hace(25.1), actualizadoEn: hace(25.1), resueltoEn: null, enlace: null, estadoPublico: 'recibido',
    detalle: 'Entro al trámite, pulso «Descargar SOAT» y la página se queda cargando.\nYa probé con otro navegador.', ciclo: 1, anonimizado: false,
    correos: { cliente: { plantilla: 'creado', estado: 'enviado', codigo: null, fecha: hace(25) }, responsable: null, mensajes: [] },
    reportante: { nombre: 'Laura Peña Ficticia', correo: 'laura.pena@correo.test', telefono: '3000000123' }, origen: { id: uuid(1), nombre: 'FLIT 2' }, canal: 'api',
    compania: { id: 5, nombre: 'Transportes de Prueba S.A.S.' }, moduloRecibido: 'Documentos', submoduloRecibido: null,
    referencias: [{ tipo: 'tramite', valor: 'ZZA101' }], adjuntos: [], ...extra,
  };
  return { ...t, bloque: bloqueDe(t) };
}

let consecutivo = 0;
export function evento(orden: number, tipo: TicketEventoDto['tipo'], extra: Partial<TicketEventoDto> = {}): TicketEventoDto {
  const id = uuid(900_000 + ++consecutivo);
  return {
    id, orden, operacionId: id, tipo, visibilidad: ['respuesta_publica', 'resuelto', 'creado'].includes(tipo) ? 'publica' : 'interna',
    actor: { tipo: 'usuario', nombre: 'Marta Prueba' }, campo: null, anterior: null, nuevo: null, texto: null, textoAnonimizado: false, creadoEn: hace(0), ...extra,
  } as TicketEventoDto;
}
const creado = () => evento(1, 'creado', { actor: { tipo: 'sistema', nombre: 'FLIT 2' }, creadoEn: hace(25.1) });

export const TICKETS = (): TicketDetalleDto[] => [
  ticket(100042, { prioridad: 'alta', adjuntos: [{ id: uuid(501), nombre: 'pantallazo.png', mime: 'image/png', bytes: 90_000, origen: 'api', creadoEn: hace(25.1) }] }),
  ticket(100043, { titulo: 'El recibo del impuesto sale con otra placa', sistema: { id: uuid(2), nombre: 'Quala' }, modulo: null, creadoEn: hace(3.2) }),
  ticket(100044, {
    titulo: 'El trámite quedó sin organismo', responsable: { ...resp(JULIAN), activo: false }, estado: 'en_gestion', version: 4, creadoEn: hace(20),
  }),
  ticket(100045, { titulo: 'No llegó el correo con la factura', estado: 'en_gestion', responsable: resp(YO), version: 3 }),
  ticket(100046, {
    titulo: 'La firma digital no abre en el teléfono', estado: 'en_gestion', responsable: resp(OSCAR), version: 5, prioridad: 'baja',
    enlace: { estado: 'vigente', venceEn: new Date(Date.now() + 20 * 86_400_000).toISOString() },
    correos: { cliente: { plantilla: 'avance', estado: 'no_salio', codigo: 'error_envio', fecha: hace(2) }, responsable: { plantilla: 'asignado', estado: 'enviado', codigo: null, fecha: hace(4) }, mensajes: [] },
  }),
  ticket(100047, { titulo: 'Falta un vehículo en el informe', estado: 'en_espera', motivoEspera: 'tercero', responsable: resp(JULIAN), version: 6 }),
  ticket(100040, {
    titulo: 'No podía entrar con mi usuario', estado: 'resuelto', responsable: resp(YO), version: 9, resueltoEn: hace(48), creadoEn: hace(90),
    correos: { cliente: { plantilla: 'resuelto', estado: 'enviado', codigo: null, fecha: hace(48) }, responsable: null, mensajes: [] },
  }),
];

/** Lo que puede traer un cuerpo JSON de este módulo; cada ruta lee solo lo suyo. */
type Cuerpo = BuscarTicketsBody & CrearTicketConsolaBody & CambiarEstadoTicketBody & ClasificarTicketBody & ReabrirTicketBody & VistaCorreoTicketBody
  & { aMi?: boolean; mensaje?: string; nota: string };

export interface Mock {
  tickets: TicketDetalleDto[]; eventos: Record<string, TicketEventoDto[]>;
  /** Todo lo que pidió la pantalla, en orden. */
  pedidos: { metodo: string; ruta: string; cuerpo: Record<string, unknown> }[];
  /** Lo que se le hace a cada petición cuya ruta termine así, hasta que se quite. */
  fallar: Map<string, (route: Route) => Promise<void>>;
  impedimento: 'sin_correo' | 'dominio_no_permitido' | 'envio_apagado' | null;
  /** Otra persona cambia el ticket sin que la pantalla se entere. */
  cambioAjeno: (numero: number, cambio: Partial<TicketDetalleDto>, ev: Partial<TicketEventoDto> & { tipo: TicketEventoDto['tipo'] }) => void;
}

export async function mockSoporte(page: Page, tickets: TicketDetalleDto[] = TICKETS()): Promise<Mock> {
  const m: Mock = {
    tickets, eventos: Object.fromEntries(tickets.map((t) => [t.id, [creado()]])), pedidos: [], fallar: new Map(), impedimento: null,
    cambioAjeno: (numero, cambio, ev) => {
      const t = m.tickets.find((x) => x.numero === numero)!;
      Object.assign(t, cambio, { version: t.version + 1 });
      t.bloque = bloqueDe(t);
      m.eventos[t.id].push(evento(m.eventos[t.id].length + 1, ev.tipo, { actor: { tipo: 'usuario', nombre: 'Julián Ejemplo' }, ...ev }));
    },
  };
  const fila = (t: TicketDetalleDto): TicketFilaDto => {
    const { id, numero, titulo, estado, motivoEspera, prioridad, bloque, sistema, modulo, submodulo, tipo, area, responsable, version, creadoEn, actualizadoEn, resueltoEn } = t;
    return { id, numero, titulo, estado, motivoEspera, prioridad, bloque, sistema, modulo, submodulo, tipo, area, version, creadoEn, actualizadoEn, resueltoEn,
      responsable: responsable && { id: responsable.id, nombre: responsable.nombre, activo: responsable.activo } };
  };
  const buscar = (b: Partial<BuscarTicketsBody>): TicketsPaginaDto => {
    const base = m.tickets.filter((t) => (!b.texto || `${t.numero} ${t.titulo} ${t.reportante.nombre} ${t.referencias.map((r) => r.valor).join(' ')}`.toLowerCase().includes(String(b.texto).toLowerCase()))
      && (!b.responsable || (b.responsable === 'sin_asignar' ? !t.responsable : t.responsable?.id === (b.responsable === 'mios' ? YO.id : b.responsable.asignableId)))
      && (!b.sistemaIds || b.sistemaIds.includes(t.sistema.id)) && (!b.areaIds || b.areaIds.includes(t.area?.id ?? '')) && (!b.prioridades || b.prioridades.includes(t.prioridad)));
    const de = (e: string) => base.filter((t) => t.estado === e).length;
    const orden = ['sin_tomar', 'en_curso', 'en_espera', 'resuelto'];
    const filas = base.filter((t) => (b.estados ? b.estados.includes(t.estado) : t.estado !== 'resuelto'))
      .sort((x, y) => orden.indexOf(x.bloque) - orden.indexOf(y.bloque) || x.creadoEn.localeCompare(y.creadoEn));
    const cuenta = (x: string) => filas.filter((t) => t.bloque === x).length;
    const pagina = b.pagina ?? 1;
    const tamano = b.tamano ?? 25;
    return {
      filas: filas.slice((pagina - 1) * tamano, pagina * tamano).map(fila), total: filas.length, pagina, tamano,
      conteos: { nuevo: de('nuevo'), en_gestion: de('en_gestion'), en_espera: de('en_espera'), resuelto: de('resuelto') },
      bloques: { sin_tomar: cuenta('sin_tomar'), en_curso: cuenta('en_curso'), en_espera: cuenta('en_espera'), resuelto: cuenta('resuelto') },
      sinTomarDesde: filas.find((t) => t.bloque === 'sin_tomar')?.creadoEn ?? null,
    };
  };

  await page.route(/\/api\/flito\/tickets(\/.*|\?.*)?$/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const ruta = url.pathname.replace('/api/flito/tickets', '') || '/';
    const subida = (req.headers()['content-type'] ?? '').startsWith('multipart/');
    const b = (!subida && req.method() === 'POST' && req.postData() ? req.postDataJSON() : {}) as Cuerpo;
    m.pedidos.push({ metodo: req.method(), ruta: ruta + url.search, cuerpo: { ...b } });
    const trampa = [...m.fallar].find(([fin]) => ruta.endsWith(fin));
    if (trampa) { await trampa[1](route); return; }

    if (ruta === '/opciones') return route.fulfill(json(OPCIONES));
    if (ruta === '/opciones/modulos') return route.fulfill(json(MODULOS));
    if (ruta === '/opciones/companias/buscar') return route.fulfill(json([{ id: 6, nombre: 'Flota de Muestra Ltda.' }]));
    if (ruta === '/asignables') return route.fulfill(json(PERSONAS));
    if (ruta === '/buscar') return route.fulfill(json(buscar(b)));
    if (ruta === '/') {
      const p = PERSONAS.find((x) => x.id === b.asignableId);
      const t = ticket(100078, {
        titulo: b.titulo, detalle: b.detalle, reportante: { ...b.reportante, telefono: null }, canal: 'consola', creadoEn: hace(0), responsable: p ? resp(p) : null,
        correos: { cliente: { plantilla: 'creado', estado: m.impedimento ? 'no_salio' : 'esperando', codigo: m.impedimento, fecha: hace(0) }, responsable: null, mensajes: [] },
      });
      m.tickets.push(t); m.eventos[t.id] = [creado()];
      return route.fulfill(json({ id: t.id, numero: t.numero, estado: t.estado, creadoEn: t.creadoEn, repetido: false, avisos: [] }, 201));
    }
    const porNumero = ruta.match(/^\/numero\/(\d+)$/);
    const [, id, accion = ''] = ruta.match(/^\/([0-9a-f-]{36})(?:\/(.*))?$/) ?? [];
    const t = m.tickets.find((x) => (porNumero ? x.numero === Number(porNumero[1]) : x.id === id));
    if (!t) return route.fulfill(error('no_encontrado', 404));
    if (porNumero || !accion) return route.fulfill(json(t));
    const evs = m.eventos[t.id];
    if (accion === 'eventos') return route.fulfill(json({ eventos: evs.filter((e) => e.orden > Number(url.searchParams.get('despues') ?? 0)), siguiente: null }));
    if (accion === 'adjuntos') {
      const a = { id: uuid(600 + t.adjuntos.length), nombre: 'evidencia.pdf', mime: 'application/pdf' as const, bytes: 1000, origen: 'consola' as const, creadoEn: hace(0) };
      t.adjuntos.push(a); evs.push(evento(evs.length + 1, 'adjunto', { nuevo: { valor: a.id, etiqueta: null } }));
      return route.fulfill(json({ id: a.id, repetido: false }, 201));
    }
    if (accion.startsWith('adjuntos/')) return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'content-disposition': 'attachment; filename="pantallazo.png"' }, body: 'x' });
    if (accion === 'enlace/reenviar') { t.correos.responsable = { plantilla: 'asignado', estado: 'esperando', codigo: null, fecha: hace(0) }; return route.fulfill(json({}, 202)); }
    if (accion === 'respuestas/vista') return route.fulfill(json({
      para: t.reportante.correo, impedimento: m.impedimento, asunto: b.plantilla === 'resuelto' ? `Resolvimos su ticket ${t.numero}` : `Avance de su ticket ${t.numero}`,
      texto: `Hola, Laura.\n\n${b.mensajePublico}\n\nSoporte de FLIT · Este correo no recibe respuestas.`,
    }));

    if (accion !== 'notas' && b.version !== t.version) return route.fulfill(error('ticket_cambio'));
    const antes = { estado: t.estado, responsable: t.responsable };
    const anota = (tipo: TicketEventoDto['tipo'], extra: Partial<TicketEventoDto> = {}) => evs.push(evento(evs.length + 1, tipo, extra));
    const correo = (plantilla: 'avance' | 'resuelto') => {
      const c = { plantilla, estado: m.impedimento ? 'no_salio' as const : 'esperando' as const, codigo: m.impedimento, fecha: hace(0) };
      t.correos.cliente = c; t.correos.mensajes.unshift({ ...c, eventoId: evs.at(-1)!.id });
    };
    const pasa = (e: TicketDetalleDto['estado']) => { t.estado = e; anota('estado', { campo: 'estado', anterior: { valor: antes.estado, etiqueta: null }, nuevo: { valor: e, etiqueta: null } }); };
    if (accion === 'notas') anota('nota_interna', { texto: b.nota });
    else if (accion === 'asignar') {
      const p = b.aMi ? YO : PERSONAS.find((x) => x.id === b.asignableId)!;
      t.responsable = resp(p);
      t.enlace = p.acceso === 'con_acceso' ? null : { estado: 'sin_enviar', venceEn: null };
      anota('asignacion', { texto: b.mensaje ?? null, anterior: antes.responsable && { valor: antes.responsable.id, etiqueta: antes.responsable.nombre }, nuevo: { valor: p.id, etiqueta: p.nombre } });
      if (t.estado === 'nuevo') pasa('en_gestion');
    } else if (accion === 'estado') {
      pasa(b.estado); t.motivoEspera = b.motivoEspera ?? null;
      if (b.motivoEspera) evs.push(evento(evs.length + 1, 'estado', { operacionId: evs.at(-1)!.operacionId, campo: 'motivo_espera', nuevo: { valor: b.motivoEspera, etiqueta: null } }));
    } else if (accion === 'clasificacion') {
      if (b.prioridad) { anota('clasificacion', { campo: 'prioridad', anterior: { valor: t.prioridad, etiqueta: 'Media' }, nuevo: { valor: b.prioridad, etiqueta: 'Alta' } }); t.prioridad = b.prioridad; }
      if (b.companiaId) t.compania = { id: 6, nombre: 'Flota de Muestra Ltda.' };
      if (b.referencias) t.referencias = b.referencias;
    } else if (accion === 'respuestas') { anota('respuesta_publica', { texto: b.mensajePublico }); correo('avance'); }
    else if (accion === 'resolver') { t.estado = 'resuelto'; anota('resuelto', { texto: b.mensajePublico }); correo('resuelto'); }
    else if (accion === 'reabrir') { t.estado = 'en_gestion'; anota('reabierto', { texto: b.motivo }); }
    if (accion !== 'notas') t.version += 1;
    t.bloque = bloqueDe(t);
    return route.fulfill(json({ id: t.id, numero: t.numero, estado: t.estado, motivoEspera: t.motivoEspera, asignableId: t.responsable?.id ?? null, version: t.version }));
  });
  return m;
}
export { json as jsonSoporte };
