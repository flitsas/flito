// Datos 100 % FICTICIOS de la maqueta (Épica #15202). Ninguna persona, correo, placa ni caso es real.
export type Estado = 'nuevo' | 'gestion' | 'espera' | 'resuelto';
export type Prioridad = 'Alta' | 'Media' | 'Baja';
export type TipoAns = 'vencido' | 'por_vencer' | 'a_tiempo' | 'pausa' | 'cumplido';
export interface Persona { id: string; nombre: string; area: string; correo: string; cuenta: string | null; abiertos: number; activa: boolean; sinAcceso?: boolean }
export interface Ticket {
  n: number; titulo: string; sistema: string; modulo: string; submodulo?: string; canal: string; tipo: string; area: string;
  prioridad: Prioridad; estado: Estado; ans: TipoAns; ansTexto: string; responsable: string | null; espera?: string;
  reporta: string; correo: string; detalle: string; incidente?: number; referencia?: string; creado: string; adjuntos?: string[];
}

export const YO = 'Marta Demo';
export const PERSONAS: Persona[] = [
  { id: 'p1', nombre: 'Marta Demo', area: 'Soporte', correo: 'marta.demo@ejemplo.com', cuenta: 'marta.demo', abiertos: 2, activa: true },
  { id: 'p2', nombre: 'Julián Prueba', area: 'Soporte', correo: 'julian.prueba@ejemplo.com', cuenta: 'julian.prueba', abiertos: 0, activa: true },
  { id: 'p3', nombre: 'Paula Muestra', area: 'Tecnología', correo: 'paula.muestra@ejemplo.com', cuenta: 'paula.muestra', abiertos: 14, activa: true },
  { id: 'p4', nombre: 'Óscar Ficticio', area: 'Tecnología', correo: 'oscar.ficticio@ejemplo.com', cuenta: null, abiertos: 6, activa: true },
  { id: 'p5', nombre: 'Nidia Simulada', area: 'Financiera', correo: 'nidia.simulada@ejemplo.com', cuenta: 'nidia.simulada', abiertos: 2, activa: true, sinAcceso: true },
  { id: 'p6', nombre: 'Tránsito Externo Demo', area: 'Operaciones', correo: 'mesa@transitodemo.test', cuenta: null, abiertos: 0, activa: true },
  { id: 'p7', nombre: 'Rubén Inventado', area: 'Operaciones', correo: 'ruben.inventado@ejemplo.com', cuenta: 'ruben.inventado', abiertos: 0, activa: false },
];
export const persona = (nombre: string | null) => PERSONAS.find((p) => p.nombre === nombre) ?? null;

export const SISTEMAS = ['FLIT 2.0', 'FLITO', 'SITTI', 'Pagos Demo'];
export const AREAS = ['Soporte', 'Tecnología', 'Operaciones', 'Financiera'];
export const TIPOS = ['Falla', 'Consulta', 'Solicitud', 'Mejora'];
export const MODULOS: Record<string, string[]> = {
  'FLIT 2.0': ['Consulta RUNT', 'Trámites', 'Firma digital', 'Usuarios'],
  FLITO: ['SOAT', 'Comprobantes', 'Logística'], SITTI: ['Derechos de tránsito'], 'Pagos Demo': ['Recargas'],
};

const base = { canal: 'API', tipo: 'Falla', area: 'Soporte', prioridad: 'Media' as Prioridad, creado: '30 dic, 8:15 a. m.' };
export const TICKETS: Ticket[] = [
  { ...base, n: 100051, titulo: 'No me deja firmar el contrato de mandato', sistema: 'FLIT 2.0', modulo: 'Firma digital', submodulo: 'Mandatos', estado: 'nuevo', ans: 'vencido', ansTexto: 'Vencido hace 3 h', responsable: null, espera: '1 día y 1 h', prioridad: 'Media', reporta: 'Laura Peña Ficticia', correo: 'laura.pena@correo.test', creado: '29 dic, 9:20 a. m.', referencia: 'Trámite 2026-000812 · Placa ZZK482', adjuntos: ['pantalla-firma.png'],
    detalle: 'Al darle «Firmar» me sale una pantalla en blanco. Ya probé en otro computador y pasa lo mismo. Lo necesito para entregar el trámite hoy.' },
  { ...base, n: 100056, titulo: 'El valor del SOAT sale en cero', sistema: 'FLITO', modulo: 'SOAT', estado: 'nuevo', ans: 'por_vencer', ansTexto: 'Vence en 50 min', responsable: null, espera: '3 h', prioridad: 'Alta', reporta: 'Camilo Ejemplo', correo: 'camilo@correo.test', canal: 'FLITO', detalle: 'La cola de SOAT muestra valor 0 en tres solicitudes de hoy.' },
  { ...base, n: 100057, titulo: '¿Cómo cambio el correo de un usuario?', sistema: 'FLIT 2.0', modulo: 'Usuarios', estado: 'nuevo', ans: 'a_tiempo', ansTexto: 'Quedan 7 h', responsable: null, espera: '40 min', prioridad: 'Media', tipo: 'Consulta', canal: 'Mía', reporta: 'Diana Supuesta', correo: 'diana@correo.test', detalle: 'Necesito cambiar el correo de una persona que ya no trabaja con nosotros.' },
  { ...base, n: 100038, titulo: 'Pago aprobado que no aparece en la bolsa', sistema: 'Pagos Demo', modulo: 'Recargas', estado: 'gestion', ans: 'vencido', ansTexto: 'Vencido hace 5 h', responsable: 'Nidia Simulada', area: 'Financiera', prioridad: 'Alta', reporta: 'Empresa Ejemplo S.A.S.', correo: 'pagos@empresa-ejemplo.test', detalle: 'Hicimos una recarga el lunes y no se ve en la bolsa.' },
  { ...base, n: 100042, titulo: 'El PDF del contrato sale sin la segunda firma', sistema: 'FLIT 2.0', modulo: 'Firma digital', submodulo: 'Contratos', estado: 'gestion', ans: 'por_vencer', ansTexto: 'Vence en 1 h 20 min', responsable: YO, prioridad: 'Media', reporta: 'Laura Peña Ficticia', correo: 'laura.pena@correo.test', referencia: 'Trámite 2026-000790 · Placa ZZH773', adjuntos: ['contrato-demo.pdf', 'pantalla-error.png'], creado: '30 dic, 8:05 a. m.',
    detalle: 'Firmamos las dos personas, pero el PDF que se descarga solo trae la firma del vendedor. El organismo nos lo devolvió por eso.' },
  { ...base, n: 100044, titulo: 'Agregar el campo «sede» al reporte', sistema: 'FLITO', modulo: 'Logística', estado: 'gestion', ans: 'a_tiempo', ansTexto: 'Quedan 18 h', responsable: 'Óscar Ficticio', area: 'Tecnología', tipo: 'Mejora', prioridad: 'Baja', reporta: 'Julián Prueba', correo: 'julian.prueba@ejemplo.com', canal: 'FLITO', detalle: 'Hace falta la sede en el Excel de logística.' },
  { ...base, n: 100033, titulo: 'No llega el código para ingresar', sistema: 'SITTI', modulo: 'Derechos de tránsito', estado: 'espera', ans: 'pausa', ansTexto: 'En pausa · quedaban 3 h', responsable: YO, reporta: 'Hernán Supuesto', correo: 'hernan@correo.test', canal: 'Mateo', creado: '29 dic, 2:40 p. m.', detalle: 'No me llega el código al celular.' },
  { ...base, n: 100029, titulo: 'Factura con el nombre anterior de la empresa', sistema: 'FLITO', modulo: 'Comprobantes', estado: 'espera', ans: 'pausa', ansTexto: 'En pausa · quedaban 6 h', responsable: 'Nidia Simulada', area: 'Financiera', tipo: 'Solicitud', reporta: 'Transportes Demo', correo: 'contabilidad@demo.test', detalle: 'La factura salió con la razón social anterior.' },
  { ...base, n: 100019, titulo: 'Usuario bloqueado después de vacaciones', sistema: 'FLIT 2.0', modulo: 'Usuarios', estado: 'resuelto', ans: 'cumplido', ansTexto: 'Resuelto a tiempo', responsable: 'Julián Prueba', reporta: 'Inés Ejemplo', correo: 'ines@correo.test', detalle: 'No puedo entrar desde que volví.' },
  { ...base, n: 100047, titulo: 'La consulta al RUNT no responde', sistema: 'FLIT 2.0', modulo: 'Consulta RUNT', estado: 'gestion', ans: 'por_vencer', ansTexto: 'Vence en 45 min', responsable: 'Paula Muestra', area: 'Tecnología', prioridad: 'Alta', incidente: 12, reporta: 'Inés Ejemplo', correo: 'ines@correo.test', canal: 'Mía', detalle: 'Consulto cualquier placa y sale «no pudimos conectar».' },
];
export const ticket = (n: number) => TICKETS.find((t) => t.n === n) ?? null;

const QUIEN = ['Inés Ejemplo', 'Laura Peña Ficticia', 'Camilo Ejemplo', 'Diana Supuesta', 'Hernán Supuesto', 'Sara Muestra', 'Bruno Inventado', 'Olga Demo', 'Iván Prueba', 'Rosa Simulada', 'Empresa Ejemplo S.A.S.', 'Transportes Demo', 'Inés Ejemplo', 'Camilo Ejemplo'];
const FRASES = ['La consulta al RUNT no responde', 'No carga la información del vehículo', 'Sale «no pudimos conectar» al consultar placa', 'RUNT caído'];
export const DEL_INCIDENTE = QUIEN.map((q, i) => ({ n: i === 0 ? 100047 : 100057 + i, titulo: FRASES[i % 4], quien: q, hora: `9:${String(12 + i * 3).padStart(2, '0')} a. m.`, canal: ['Mía', 'API', 'Mateo'][i % 3] }));
const COMPR = ['No carga la lista de comprobantes', 'Comprobantes se queda cargando', 'No veo mis comprobantes de hoy', 'La página de comprobantes no abre', 'Comprobantes en blanco'];
const CODIGO = ['El código llega tarde', 'No me llega el código a tiempo', 'Código vencido al ingresar', 'El correo del código demora', 'Código tarde en SITTI'];
/** Tickets de cada incidente. El 12 trae dos personas que reportaron dos veces. */
export const ticketsDe = (n: number) => (n === 12 ? DEL_INCIDENTE : (n === 13 ? COMPR : CODIGO).map((titulo, i) => ({ n: (n === 13 ? 100071 : 100022) + i, titulo, quien: QUIEN[5 + i], hora: n === 13 ? `9:${String(5 + i * 10).padStart(2, '0')} a. m.` : `4:${40 + i * 4} p. m.`, canal: ['API', 'Mateo'][i % 2] })));

export interface Incidente { n: number; titulo: string; sistema: string; modulo: string; tickets: number; personas: number; desde: string; responsable: string | null; estado: 'nuevo' | 'activo' }
export const INCIDENTES: Incidente[] = [
  { n: 13, titulo: 'Comprobantes no carga', sistema: 'FLITO', modulo: 'Comprobantes', tickets: 5, personas: 5, desde: 'Hoy, 9:05 a. m.', responsable: null, estado: 'nuevo' },
  { n: 12, titulo: 'La consulta al RUNT no responde', sistema: 'FLIT 2.0', modulo: 'Consulta RUNT', tickets: 14, personas: 12, desde: 'Hoy, 9:12 a. m.', responsable: 'Paula Muestra', estado: 'activo' },
  { n: 11, titulo: 'Correos con código llegan tarde', sistema: 'SITTI', modulo: 'Derechos de tránsito', tickets: 5, personas: 5, desde: 'Ayer, 4:40 p. m.', responsable: 'Óscar Ficticio', estado: 'activo' },
];
export const SOLUCION = {
  incidente: 7, fecha: '14 de noviembre', causa: 'El PDF se generaba antes de guardar la segunda firma.',
  solucion: 'Volver a generar el PDF desde el trámite, en Documentos › Regenerar.',
  respuesta: 'Ya corregimos el documento. Puede descargarlo de nuevo desde su trámite y verá las dos firmas.',
};
