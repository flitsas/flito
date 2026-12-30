// La guía: índice de pantallas y las reglas que no se ven en una pantalla.
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import InlineAlert from '@/components/flit/InlineAlert';
import { FlitTable, FlitTh, FlitTr } from '@/components/flit/flitPageKit';
import { ChipEstado, Tarjeta, tenue } from './piezas';
import { VISTAS } from './vistas';

const td = 'px-3.5 py-2.5 text-sm align-top';
const Tabla = ({ nombre, cab, filas }: { nombre: string; cab: string[]; filas: ReactNode[][] }) => (
  <FlitTable label={nombre}><thead><FlitTr>{cab.map((c) => <FlitTh key={c}>{c}</FlitTh>)}</FlitTr></thead>
    <tbody>{filas.map((f, i) => <FlitTr key={i}>{f.map((c, j) => (j ? <td key={j} className={td}>{c}</td> : <td key={j} className={`${td} font-semibold`} data-celda-titulo=""><div>{c}</div></td>))}</FlitTr>)}</tbody></FlitTable>);
const Lista = ({ l }: { l: ReactNode[] }) => <ul className="m-0 list-disc space-y-1.5 pl-5 text-sm">{l.map((x, i) => <li key={i}>{x}</li>)}</ul>;
const Codigo = ({ t }: { t: string }) => <pre className="m-0 overflow-x-auto rounded-[9px] bg-[var(--kit-tinta-fija)] p-4 text-[0.8125rem] leading-relaxed text-white"><code>{t}</code></pre>;

function Pantallas() {
  const grupos = [...new Set(VISTAS.map((v) => v.g))].filter((g) => g !== 'Guía');
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 lg:items-start">
      {grupos.map((g) => <Tarjeta key={g} titulo={g}><ul className="m-0 list-none p-0">{VISTAS.filter((v) => v.g === g).map((v) => <li key={v.id} className="border-t border-[color:var(--color-border)] first:border-t-0"><Link to={v.r} className="-mx-2 block rounded-[9px] px-2 py-2 transition-colors hover:bg-[var(--kit-hover)]"><strong className="block text-sm font-semibold text-[color:var(--color-action)]">{v.n}</strong><span className={`block text-[0.8125rem] ${tenue}`}>{v.q}</span></Link></li>)}</ul></Tarjeta>)}
    </div>
  );
}

const PASOS = [['Llega', 'Por la API, por Mía o Mateo, o creado en FLITO. Recibe su número y el cliente se entera por correo.'], ['Se clasifica', 'FLITO pone el área según el módulo o el sistema, y revisa si hay otros iguales.'], ['Alguien lo toma', 'O se le asigna a una persona, con o sin cuenta. Empieza la gestión.'], ['Se trabaja', 'Notas internas, preguntas al cliente y reasignaciones. Todo queda en la bitácora.'], ['El equipo lo resuelve', 'El cliente recibe la solución. La causa queda guardada para la próxima vez.']];
const Reglas = () => (
  <div className="flex flex-col gap-4 [&>*]:min-w-0">
    <ol className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-5">{PASOS.map(([t, d], i) => <li key={t} className="card !mt-0"><strong className="block text-base font-semibold text-[color:var(--color-action)]">{i + 1}. {t}</strong><span className="mt-1 block text-sm">{d}</span></li>)}</ol>
    <Tarjeta titulo="Estados"><Tabla nombre="Estados" cab={['Estado', 'Qué significa', 'Reloj del ANS', 'Lo que ve el sistema de origen']} filas={[
      [<ChipEstado key="n" e="nuevo" />, 'Llegó y nadie lo ha tomado.', 'Corre', 'Recibido'], [<ChipEstado key="g" e="gestion" />, 'Alguien lo está atendiendo.', 'Corre', 'En gestión'],
      [<ChipEstado key="e" e="espera" />, 'Falta un dato del cliente, un tercero o una entrega.', 'En pausa', 'En gestión'], [<ChipEstado key="r" e="resuelto" />, 'El equipo dio la solución. Solo el equipo lo reabre.', 'Se detiene', 'Resuelto']]} /></Tarjeta>
    <Tarjeta titulo="Quién hace qué"><Tabla nombre="Quién hace qué" cab={['Quién', 'Puede', 'No puede']} filas={[
      ['Cliente', 'Crear el ticket, recibir los correos y responder una pregunta puntual.', 'Entrar, cerrar, reabrir o ver la trazabilidad.'],
      ['Equipo con permiso en Soporte', 'Todo el ciclo: tomar, asignar, preguntar, agrupar, resolver y reabrir.', 'Borrar o editar la bitácora.'],
      ['Quien atiende sin cuenta', 'Ver su ticket desde el enlace y responder las veces que necesite.', 'Resolver, reasignar, ver notas internas u otros tickets.'],
      ['Sistema conectado', 'Crear tickets, adjuntar archivos y consultar el estado de los suyos.', 'Cambiar estados o ver tickets de otros sistemas.']]} /></Tarjeta>
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
      <Tarjeta titulo="Incidentes"><Lista l={['FLITO agrupa solo cuando 5 personas distintas reportan el mismo sistema, módulo y tipo en 60 minutos.', 'Quien toma el incidente queda como responsable de sus tickets sin dueño. Si no era lo mismo, los separa.', 'También se agrupa a mano, incluso entre sistemas distintos.', 'Agrupar no le avisa a nadie. Resolver siempre lo hace una persona.', 'Quien reportó varias veces recibe un solo correo con todos sus números.', 'Un ticket que se saca no vuelve a entrar solo.']} /></Tarjeta>
      <Tarjeta titulo="ANS"><Lista l={['Alta 4 horas, Media 8, Baja 24. Todo entra en Media y la prioridad la pone el equipo.', 'Solo cuentan las horas hábiles: lunes a viernes de 8:00 a 18:00, sin festivos.', 'Un ticket del sábado empieza a contar el lunes a las 8:00.', 'Se pausa solo En espera. Al retomar sigue con lo que faltaba.', '«Por vencer» es cuando queda menos del 25 % del tiempo.', 'Al vencer se avisa una vez al responsable y al equipo.', 'Al reabrir empieza un tiempo nuevo.']} /></Tarjeta>
      <Tarjeta titulo="Bitácora"><Lista l={['Guarda quién hizo qué y cuándo. No se edita ni se borra.', 'Todo es interno, salvo lo que se le envía al cliente, que queda marcado.', 'Guarda también lo que respondieron el cliente y quien atiende sin cuenta.']} /></Tarjeta>
      <Tarjeta titulo="Módulos y clasificación"><Lista l={['El sistema se sabe por la clave con la que entra el ticket.', 'El módulo y el submódulo los envía cada producto. FLITO los registra solo y quedan por revisar.', 'Si un módulo no existe o viene mal escrito, el ticket entra igual.', 'Tipo, área y prioridad son listas de FLITO, iguales para todos.']} /></Tarjeta>
    </div>
  </div>
);

const EJ = `POST /api/integracion/tickets/v1/tickets
Authorization: Bearer <clave del sistema>
Idempotency-Key: flit2-reporte-88213

{
  "titulo": "El PDF del contrato sale sin la segunda firma",
  "detalle": "Firmamos las dos personas, pero el PDF solo trae una firma.",
  "reportante": { "nombre": "Laura Peña Ficticia", "correo": "laura.pena@correo.test" },
  "modulo": "Firma digital",
  "submodulo": "Contratos",
  "tipo": "falla",
  "referencias": [{ "tipo": "tramite", "valor": "2026-000790" }]
}`;
const RESP = `201 Creado

{
  "numero": 100042,
  "estado": "recibido",
  "creadoEn": "2026-12-30T08:05:00-05:00",
  "repetido": false,
  "avisos": []
}`;
const Api = () => (
  <div className="flex flex-col gap-4 [&>*]:min-w-0">
    <Tabla nombre="Operaciones de la API" cab={['Operación', 'Para qué', 'Qué devuelve']} filas={[
      [<code key="1">POST /tickets</code>, 'Crear un ticket.', 'Número, estado y fecha.'], [<code key="2">{'POST /tickets/{numero}/adjuntos'}</code>, 'Agregar un archivo: PDF, JPG o PNG, hasta 10 MB y 5 por ticket.', 'Identificador del archivo.'],
      [<code key="3">{'GET /tickets/{numero}'}</code>, 'Consultar uno de sus tickets.', 'Número, estado, creado y resuelto. Nada más.']]} />
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start [&>*]:min-w-0"><Tarjeta titulo="Crear un ticket"><Codigo t={EJ} /></Tarjeta><Tarjeta titulo="Respuesta"><Codigo t={RESP} /></Tarjeta></div>
    <Tarjeta titulo="Qué se envía"><Tabla nombre="Campos" cab={['Dato', 'Obligatorio', 'Regla']} filas={[
      ['Sistema', 'Sí', 'No se escribe: se toma de la clave. Mía y Mateo sí indican en qué sistema fue la falla, de una lista autorizada.'], ['Título y detalle', 'Sí', 'Hasta 160 y 8.000 caracteres.'], ['Nombre y correo de quien reporta', 'Sí', 'A ese correo llegan los avisos.'],
      ['Teléfono, módulo, submódulo, tipo', 'No', 'Un tipo desconocido no rechaza el ticket: entra sin tipo.'], ['NIT del cliente', 'No', 'Sirve para aplicar su excepción de ANS.'], ['Trámites u otras referencias', 'No', 'Hasta 10.'], ['Prioridad', 'No se acepta', 'La pone el equipo.']]} /></Tarjeta>
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
      <Tarjeta titulo="Lo que la hace confiable"><Lista l={['Repetir el mismo envío devuelve el mismo ticket, no crea otro.', 'Cada producto tiene su clave, que vence y se puede suspender al instante.', 'Al cambiar la clave, la anterior sigue sirviendo hasta que se apague, para no cortar el servicio.', 'Un sistema solo ve sus tickets. Uno ajeno responde igual que uno que no existe.']} /></Tarjeta>
      <Tarjeta titulo="Cuando algo falla"><Tabla nombre="Errores" cab={['Código', 'Qué pasó']} filas={[['400', 'Falta un dato o sobra un campo.'], ['401 y 403', 'La clave no sirve o no tiene ese permiso.'], ['413 y 415', 'El archivo es muy grande o no es del tipo permitido.'], ['429', 'Demasiadas peticiones. Dice cuándo reintentar.']]} /></Tarjeta>
    </div>
  </div>
);

const Datos = () => (
  <div className="flex flex-col gap-4 [&>*]:min-w-0">
    <Tarjeta titulo="Permisos"><Tabla nombre="Permisos" cab={['Permiso', 'Qué permite', 'Quién lo tiene al inicio']} filas={[
      ['Pedir soporte', 'Enviar un ticket propio desde FLITO.', 'Todo usuario con sesión'], ['Ver tickets', 'Bandeja, detalle y bitácora.', 'Administrador'], ['Crear por otra persona', 'Registrar un ticket a nombre de alguien.', 'Administrador'], ['Gestionar', 'Tomar, asignar, preguntar, resolver y reabrir.', 'Administrador'],
      ['Gestionar incidentes', 'Agrupar, separar y resolver todos.', 'Administrador'], ['Ver el tablero', 'Las cifras del módulo.', 'Administrador'], ['Configurar', 'ANS, listas, áreas, avisos y personas.', 'Administrador'], ['Administrar accesos', 'Claves de los sistemas conectados.', 'Solo Administrador']]} />
      <p className={`m-0 mt-3 text-[0.8125rem] ${tenue}`}>El equipo de Soporte recibe los suyos desde la pantalla de roles que ya existe.</p></Tarjeta>
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
      <Tarjeta titulo="Datos personales"><Lista l={['Crear un ticket no pide autorización y el ticket se conserva, según la épica.', 'Queda registro de quién consultó los datos de quien reporta.', 'El asunto de los correos lleva el número, no datos de la persona.', 'El correo de ticket creado lleva solo el número: el título lo escribe cualquiera y podría usarse para engañar.', 'Quien atiende sin cuenta ve los archivos del cliente y los suyos, no los del equipo.', 'Los correos al cliente nunca llevan responsable, área, notas ni incidente.']} /></Tarjeta>
      <Tarjeta titulo="Enlaces por correo"><Tabla nombre="Enlaces" cab={['Enlace', 'Quien atiende sin cuenta', 'Cliente']} filas={[['Sirve', 'Varias veces', 'Una vez'], ['Vence', '30 días', '7 días'], ['Muestra', 'Su ticket y los adjuntos', 'Solo la pregunta'], ['Se apaga', 'Al reasignar, resolver o desactivar a la persona', 'Al responder o resolver']]} /></Tarjeta>
      <Tarjeta titulo="Archivos"><Lista l={['Solo PDF, JPG y PNG, comprobados por su contenido y no por el nombre.', 'Se descargan con permiso, nunca con un enlace que se pueda reenviar.', 'FLITO no tiene antivirus. La consola marca los de fuera como «Archivo externo, sin analizar».']} /></Tarjeta>
      <Tarjeta titulo="Lo que se retira con Dr. Flit"><Lista l={['El chat, su botón flotante y el envío de casos a Azure.', 'La consulta de gestión que solo usaba el chat.', 'Se conserva la Ayuda de FLITO, que no depende de él.', 'Se retira al final, cuando «Pedir soporte» ya funcione.']} /></Tarjeta>
    </div>
  </div>
);

const DECIDIDO: [string, string][] = [
  ['Avances al cliente', 'El equipo puede contarle un avance antes de resolver, si lo considera útil. Le llega por correo.'],
  ['Agrupación automática', '5 personas con la misma falla en 60 minutos. Se puede cambiar por módulo.'],
  ['Número de los tickets', 'Empiezan en 100001, para no confundirlos con los de Azure ni con los PR.'],
  ['Horas y horario del ANS', 'Alta 4, Media 8, Baja 24. Lunes a viernes de 8:00 a 18:00.'],
  ['Tipos', 'Falla, Consulta, Solicitud y Mejora.'],
  ['Áreas', 'Soporte, Tecnología, Operaciones y Financiera. Se editan en la configuración.'],
  ['Asignación al llegar', 'FLITO pone el área según el módulo o el sistema. A la persona la pone el equipo.'],
  ['Tomar un incidente', 'Sus tickets sin responsable quedan a nombre de quien lo toma.'],
  ['Asignar a otra persona', 'El ticket pasa de una vez a En gestión.'],
  ['El cliente no responde', 'A los 7 días vuelve a En gestión y se avisa al responsable. Nunca se cierra solo.'],
  ['Reabrir', 'El ANS empieza de cero. Al cliente se le avisa al volver a resolver.'],
  ['Pedir soporte desde FLITO', 'Todo usuario con sesión, incluidos clientes y proveedores.'],
  ['Quien atiende sin cuenta', 'Ve el caso y los adjuntos, no el contacto del cliente.'],
  ['Enlace vencido', 'Se puede pedir otro, hasta tres por día, y solo llega al correo ya registrado.'],
  ['Adjuntar al responder con enlace', 'Un archivo por respuesta.'],
  ['Menú', 'Soporte va en Operaciones.'],
];
const ENTREGAS: [string, string][] = [
  ['Base del ticket', 'Ticket, estados, bitácora, listas, módulos, personas y permisos.'],
  ['API para los productos', 'Crear, adjuntar y consultar, con las claves de cada sistema.'],
  ['Avisos y enlaces', 'Correos, campana y enlace para quien atiende sin cuenta.'],
  ['Bandeja y ticket', 'Bandeja, detalle, crear, asignar y resolver.'],
  ['Personas, configuración y Pedir soporte', 'También la página de quien atiende sin cuenta.'],
  ['ANS, incidentes y preguntas', 'Las reglas y los cálculos, sin pantallas.'],
  ['Pantallas de ANS, incidentes y tablero', 'También la página donde responde el cliente.'],
  ['Mía, Mateo y retiro de Dr. Flit', 'Va al final, cuando lo demás ya funcione.'],
];
const Decidir = () => (
  <div className="flex flex-col gap-4 [&>*]:min-w-0">
    <Tarjeta titulo="Lo que quedó decidido"><Tabla nombre="Decisiones" cab={['Tema', 'Decisión']} filas={DECIDIDO.map(([a, b]) => [a, b])} /></Tarjeta>
    <Tarjeta titulo="Orden de construcción"><Tabla nombre="Orden" cab={['Entrega', 'Qué incluye']} filas={ENTREGAS.map(([a, b], i) => [`${i + 1}. ${a}`, b])} />
      <p className={`m-0 mt-3 text-[0.8125rem] ${tenue}`}>Se prueba todo junto en local antes de integrarlo.</p></Tarjeta>
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
      <Tarjeta titulo="No va en esta épica"><Lista l={['Portal del cliente, enlace general y código QR.', 'Cierre o reapertura por el cliente.', 'Alertas del monitor de trámites.', 'Pasar los casos viejos de Azure y del Centro de Soporte: se terminan allá.', 'Usar el número del ticket en ramas y PR: se cambia aparte.']} /></Tarjeta>
      <Tarjeta titulo="Queda para después"><Lista l={['Buzón soporte@ que crea tickets.', 'Consultas guardadas.', 'PQR con plazo de ley.', 'Centro de agentes.']} /></Tarjeta>
    </div>
    <InlineAlert tono="warn" titulo="Depende de otras personas"><p className="m-0">Jurídico debe validar que el ticket se conserve sin pedir autorización: hoy la política publicada dice otra cosa. Producto valida lo que sale de la épica. FLIT 2.0, Mía y Mateo deben conectarse a la API.</p></InlineAlert>
  </div>
);

export default function Guia() {
  const { s } = useParams();
  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-4 py-5 sm:px-7">
      <PageHeaderCard title="Módulo de Soporte" icono="log-qx" miga={[]} subtitle={`Todo lo que va a tener, en ${VISTAS.filter((v) => v.g !== 'Guía').length} vistas que puedes usar. Los datos son ficticios.`} />
      <Pestanas etiqueta="Secciones de la guía" pestanas={[{ id: 'p', etiqueta: 'Pantallas', to: '/guia' }, { id: 'r', etiqueta: 'Cómo funciona', to: '/guia/reglas' }, { id: 'a', etiqueta: 'API', to: '/guia/api' }, { id: 'd', etiqueta: 'Permisos y datos', to: '/guia/datos' }, { id: 'q', etiqueta: 'Decisiones y orden', to: '/guia/decidir' }]} />
      {s === 'reglas' ? <Reglas /> : s === 'api' ? <Api /> : s === 'datos' ? <Datos /> : s === 'decidir' ? <Decidir /> : <Pantallas />}
    </div>
  );
}
