// Épica #15202 (ADR-0069) — Cómo se llama en el negocio cada operación de los tickets de soporte. Mismas reglas que
// `catalogo-operaciones.ts`, de donde se concatena con un spread; vive aparte por la regla de 800 líneas.
import {
  FUNCION_TICKETS_CONFIGURAR, FUNCION_TICKETS_CREAR, FUNCION_TICKETS_CREDENCIALES, FUNCION_TICKETS_OPERAR, FUNCION_TICKETS_RESOLVER,
  FUNCION_TICKETS_VER,
} from '@operaciones/shared-types';
import type { OperacionDeclarada } from './catalogo-operaciones.js';

const TCK = 'flito-tickets/flito-tickets.routes.ts';
const TCK_CONF = 'flito-tickets/flito-tickets.config.routes.ts';
const TCK_CRED = 'flito-tickets/flito-tickets.credenciales.routes.ts';

type Funcion = Omit<OperacionDeclarada, 'llave'>;
const VER: Funcion = {
  codigo: FUNCION_TICKETS_VER, nombre: 'Ver los tickets de soporte',
  descripcion: 'Consultar los tickets de todos los sistemas, con los datos de quien reportó y su historial.',
};
const CREAR: Funcion = {
  codigo: FUNCION_TICKETS_CREAR, nombre: 'Crear tickets a nombre de otra persona',
  descripcion: 'Registrar un ticket que alguien reportó por teléfono, correo o chat.',
};
const OPERAR: Funcion = {
  codigo: FUNCION_TICKETS_OPERAR, nombre: 'Gestionar los tickets de soporte',
  descripcion: 'Tomar, asignar, clasificar, anotar y responder tickets, y cambiar su estado sin resolverlos.',
};
const RESOLVER: Funcion = {
  codigo: FUNCION_TICKETS_RESOLVER, nombre: 'Resolver y reabrir tickets de soporte',
  descripcion: 'Cerrar un ticket con el mensaje que recibe quien lo reportó, o volver a abrirlo.',
};
const CONFIGURAR: Funcion = {
  codigo: FUNCION_TICKETS_CONFIGURAR, nombre: 'Configurar los tickets de soporte',
  descripcion: 'Administrar tipos, áreas, prioridades, módulos, reglas de área y las personas a las que se asignan tickets.',
};
const CREDENCIALES: Funcion = {
  codigo: FUNCION_TICKETS_CREDENCIALES, nombre: 'Administrar accesos de sistemas',
  descripcion: 'Registrar los sistemas que pueden crear tickets y emitir, cambiar o revocar sus claves de acceso.',
};

const op = (llave: string, funcion: Funcion): OperacionDeclarada => ({ llave, ...funcion });

export const OPERACIONES_DECLARADAS_TICKETS: OperacionDeclarada[] = [
  op(`${TCK} GET /opciones`, VER),
  op(`${TCK} GET /opciones/modulos`, VER),
  op(`${TCK} POST /opciones/companias/buscar`, OPERAR),
  op(`${TCK} GET /asignables`, OPERAR),
  op(`${TCK} POST /`, CREAR),
  op(`${TCK} POST / [asignar]`, OPERAR), // en línea: `asignableId` en el cuerpo
  op(`${TCK} POST /buscar`, VER),
  op(`${TCK} GET /numero/:numero`, VER),
  op(`${TCK} GET /:id`, VER),
  op(`${TCK} GET /:id/eventos`, VER),
  op(`${TCK} POST /:id/adjuntos`, CREAR),
  op(`${TCK} GET /:id/adjuntos/:adjuntoId`, VER),
  op(`${TCK} POST /:id/estado`, OPERAR),
  op(`${TCK} POST /:id/clasificacion`, OPERAR),
  op(`${TCK} POST /:id/asignar`, OPERAR),
  op(`${TCK} POST /:id/notas`, OPERAR),
  op(`${TCK} POST /:id/respuestas`, OPERAR),
  op(`${TCK} POST /:id/respuestas/vista`, OPERAR),
  op(`${TCK} POST /:id/resolver`, RESOLVER),
  op(`${TCK} POST /:id/reabrir`, RESOLVER),
  op(`${TCK} POST /:id/enlace/reenviar`, OPERAR),
  op(`${TCK} POST /:id/enlace/revocar`, OPERAR),
  op(`${TCK_CONF} GET /catalogos`, CONFIGURAR),
  op(`${TCK_CONF} POST /catalogos/tipos`, CONFIGURAR),
  op(`${TCK_CONF} PATCH /catalogos/tipos/:id`, CONFIGURAR),
  op(`${TCK_CONF} POST /catalogos/areas`, CONFIGURAR),
  op(`${TCK_CONF} PATCH /catalogos/areas/:id`, CONFIGURAR),
  op(`${TCK_CONF} PATCH /catalogos/prioridades/:codigo`, CONFIGURAR),
  op(`${TCK_CONF} GET /catalogos/modulos`, CONFIGURAR),
  op(`${TCK_CONF} PATCH /catalogos/modulos/:id`, CONFIGURAR),
  op(`${TCK_CONF} POST /catalogos/modulos/:id/fusionar`, CONFIGURAR),
  op(`${TCK_CONF} GET /reglas/areas`, CONFIGURAR),
  op(`${TCK_CONF} PUT /reglas/areas`, CONFIGURAR),
  op(`${TCK_CONF} DELETE /reglas/areas/:id`, CONFIGURAR),
  op(`${TCK_CONF} POST /directorio/buscar`, CONFIGURAR),
  op(`${TCK_CONF} POST /directorio/cuentas/buscar`, CONFIGURAR),
  op(`${TCK_CONF} POST /directorio`, CONFIGURAR),
  op(`${TCK_CONF} PATCH /directorio/:id`, CONFIGURAR),
  op(`${TCK_CONF} POST /directorio/:id/vincular`, CONFIGURAR),
  op(`${TCK_CONF} GET /correo`, CONFIGURAR),
  op(`${TCK_CONF} PUT /correo`, CONFIGURAR),
  op(`${TCK_CRED} GET /sistemas`, CREDENCIALES),
  op(`${TCK_CRED} POST /sistemas`, CREDENCIALES),
  op(`${TCK_CRED} PATCH /sistemas/:id`, CREDENCIALES),
  op(`${TCK_CRED} POST /sistemas/:id/credenciales`, CREDENCIALES),
  op(`${TCK_CRED} POST /credenciales/:id/rotar`, CREDENCIALES),
  op(`${TCK_CRED} POST /credenciales/:id/revocar`, CREDENCIALES),
];
