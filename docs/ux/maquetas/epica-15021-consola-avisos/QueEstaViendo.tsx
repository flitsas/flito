// SOLO EN LA MAQUETA (no es producto, no se implementa): recuadro para quien revisa la maqueta de B5U (Épica #15021).
// Dice en dos o tres líneas qué decisión muestra la vista. En `ruta-push` enseña además cómo se ve el aviso push en
// la pantalla bloqueada del celular (el texto sale de `copyPush`, el mismo de la spec).
import { ES_COMPANIA, ES_COORDINADOR, ORG_LOMA, VISTA, copyPush } from './mocks';

const TINTA_2 = 'text-[color:var(--color-text-secondary)]';

const TEXTOS: Array<[string, string]> = [
  ['hoy-lt', 'La bandeja de licencias pendientes es la de hoy, sin cambios: deja de ser una pestaña y se abre desde la tarjeta de «Hoy». La etapa «Hoy» sigue marcada y «Volver a Hoy» regresa.'],
  ['en-camino', 'Lo recogido que aún no tiene viaje (hoy, la pestaña «Viajes a cliente») es la primera sección de «En camino», y solo aparece cuando hay algo (D-B5-2). Debajo, lo que viene con cada mensajero y lo que llega por correo, como en la maqueta de B3U.'],
  ['en-flit', 'Igual que en la maqueta de B3U: lo que está en FLIT, con sus días, listo para programar su entrega. Aquí solo se ve dónde queda dentro de las cinco etapas.'],
  ['entregas', 'Viajes y actas vivas en una sola etapa: «Por despachar» y «En ruta». Las actas cerradas siguen a un clic, en «Cerradas · últimos 30 días»; lo anterior se busca por placa en «Historial» (D-B5-4). La lista completa de viajes queda plegada al final.'],
  ['historial', 'La búsqueda por placa va primero. La tabla de trámites de hoy sigue entera, plegada debajo, y solo se carga al abrirla (D-B5-3). La placa viaja en el cuerpo de la petición: nunca en la dirección de la página.'],
  ['config', 'Lo que se ajusta de vez en cuando sale de la barra de etapas y vive en «Configuración» (D-B5-5). Cada opción abre su pantalla con «Volver a Hoy». Cada rol ve solo las opciones que puede usar.'],
  ['perdida', 'Si una etapa responde «sin permiso», sale de la barra y queda este aviso, como hoy con las pestañas.'],
  ['campana', 'La campana vive en la barra superior de todo FLITO (D-B5-6). El número cuenta lo que no ha visto. Cada aviso lleva a su etapa y queda visto al abrirlo o con su botón de visto (D-B5-8).'],
  ['bitacora', '«Ver todos los avisos» abre la bitácora en un panel lateral, sin página nueva (D-B5-7): últimos 90 días, agrupados por día, con «Ver más» de 50 en 50.'],
  ['ruta-activar', 'Estado inicial: el celular todavía no ha pedido el permiso. Lo pide solo después de que usted toca «Activar avisos». «Ahora no» deja una línea discreta al final de la página (D-B5-11).'],
  ['ruta-activando', 'Tras el toque, el celular muestra su propio cuadro de permiso. La tarjeta espera sin que se pueda tocar dos veces.'],
  ['ruta-iphone', 'iPhone con iOS 16.4 o superior abierto en Safari: los avisos solo funcionan desde el ícono de FLITO en la pantalla de inicio. Al abrirlo desde ahí aparece la tarjeta normal.'],
  ['ruta-ios-viejo', 'iPhone con iOS anterior a 16.4: no hay avisos web. Se dice una vez y no vuelve.'],
  ['ruta-no-soportado', 'Navegador sin avisos web (por ejemplo, el navegador interno de otra app). Se dice una vez y no vuelve.'],
  ['ruta-denegado', 'El permiso se negó antes: el celular ya no vuelve a preguntar, así que la tarjeta dice dónde permitirlo.'],
  ['ruta-error', 'Falló la suscripción en el celular o el registro en FLITO. Nunca se muestra el error técnico.'],
  ['ruta-sin-senal', 'Sin señal no se puede activar: el botón queda deshabilitado y dice por qué.'],
  ['ruta-activo', 'Activados: la tarjeta desaparece, sale el mensaje de confirmación y queda una línea al final para desactivarlos en este celular.'],
  ['ruta-pospuesto', 'Tras «Ahora no» la tarjeta no vuelve a salir; la línea del final permite activarlos cuando quiera.'],
  ['ruta-campana', 'La campana del mensajero: solo sus paradas y entregas. Es la misma campana de todo FLITO.'],
];

const COMPANIA = 'La compañía ve dos etapas: «Entregas» (sus viajes y actas) e «Historial» (la tabla de sus trámites). No ve la recogida, la campana ni la configuración.';
const COORDINADOR = 'El coordinador del proveedor ve las cinco etapas con lo de su proveedor. Configuración: parámetros en solo lectura y direcciones. La tarjeta de licencias pendientes no aparece: esa bandeja es de Operaciones.';

function texto(): string {
  if (ES_COMPANIA) return COMPANIA;
  if (ES_COORDINADOR && (VISTA === 'hoy' || VISTA.startsWith('config'))) return COORDINADOR;
  const hallado = TEXTOS.find(([p]) => VISTA.startsWith(p));
  if (hallado) return hallado[1];
  return 'Las once pestañas que tendría la consola (las ocho de hoy, las dos de B3U y la temporal de B4) pasan a cinco etapas, en el orden en que viaja el documento: Hoy → En camino → En FLIT → Entregas → Historial (D-B5-1). Lo que se configura de vez en cuando sale de la barra al botón «Configuración». Las licencias pendientes de trámite son la tarjeta de «Hoy» que abre su bandeja.';
}

function AvisoPush({ titulo, cuerpo }: { titulo: string; cuerpo: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl px-3 py-2.5" style={{ background: 'rgba(28, 31, 38, 0.86)', color: '#fff' }}>
      <img src="/pwa-192.png" alt="" width={36} height={36} className="mt-0.5 rounded-lg" />
      <span className="min-w-0 flex-1">
        <span className="flex justify-between gap-2 text-xs" style={{ color: 'rgba(255,255,255,0.78)' }}>
          <span>FLITO</span><span>ahora</span>
        </span>
        <span className="block text-sm font-semibold">{titulo}</span>
        <span className="block text-sm">{cuerpo}</span>
      </span>
    </div>
  );
}

export default function QueEstaViendo() {
  const push = VISTA === 'ruta-push';
  const parada = copyPush('ot_asignada', 6, ORG_LOMA);
  const entrega = copyPush('entrega_programada', 4, null);
  return (
    <aside aria-label="Explicación de la maqueta" className="rounded-2xl border-2 border-dashed border-[color:var(--kit-azul)] p-4">
      <p className="m-0 text-xs font-bold uppercase tracking-wide">Solo en la maqueta · Qué está viendo</p>
      {push ? (
        <>
          <p className={`mb-3 mt-2 text-sm ${TINTA_2}`}>
            Así llega el aviso con el celular bloqueado. Solo dice dónde recoger y cuántos documentos son: nunca placas,
            compañías ni personas. Al tocarlo se abre «Mi ruta». Solo estos dos tipos llegan al celular (RN-AL3).
          </p>
          <div className="space-y-2 rounded-[22px] p-3" style={{ background: 'linear-gradient(160deg, #3a4a6b, #1d2433)' }}>
            <p className="m-0 text-center text-3xl font-light tabular-nums" style={{ color: '#fff' }}>9:12</p>
            <AvisoPush titulo={parada.titulo} cuerpo={parada.cuerpo} />
            <AvisoPush titulo={entrega.titulo} cuerpo={entrega.cuerpo} />
          </div>
        </>
      ) : (
        <p className={`mb-0 mt-2 text-sm ${TINTA_2}`}>{texto()}</p>
      )}
    </aside>
  );
}
