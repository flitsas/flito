// Consola de Logística con la pestaña «Direcciones de entrega» (Épica #15021, B4). DESCARTABLE: no es producto.
// Misma cabecera y misma barra que la maqueta de B3U. La pestaña nueva va al final, después de «Motivos de llegada»:
// es un catálogo, como esa, y B5U mueve las dos al menú «Configuración» de la consola por etapas (D2 de la spec).
// Si B5U ya está en `develop` cuando se implemente B4, no hay pestaña: es el ítem «Direcciones de entrega» de ese menú.
import { useEffect, useState, type ReactNode } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import FlitSelect from '@/components/flit/FlitSelect';
import { Vacio } from '@/components/flit/Cargador';
import { FlitCard, FlitEmpty } from '@/components/flit/flitPageKit';
import { useDesdeLg } from '@/components/shell/useDesdeLg';
import EtapaEnFlit from './EtapaEnFlit';
import LibretaDirecciones, { type CargaLibreta, type ModoLibreta } from './LibretaDirecciones';
import { QueEstaViendo, TINTA_1, TINTA_2 } from './piezas';
import { COMPANIAS, ES_PROVEEDOR, PROVEEDOR_SESION, VISTA, compania } from './mocks';

interface Tab { id: string; label: string; badge?: number }

const OPERACIONES: Tab[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'en-camino', label: 'En camino' },
  { id: 'en-flit', label: 'En FLIT' },
  { id: 'tramites', label: 'Trámites', badge: 1204 },
  { id: 'viajes-cliente', label: 'Viajes', badge: 12 },
  { id: 'entregas', label: 'Entregas' },
  { id: 'actas', label: 'Actas', badge: 3 },
  { id: 'viajes', label: 'Viajes adicionales' },
  { id: 'pendientes', label: 'LT pendientes', badge: 2 },
  { id: 'motivos-llegada', label: 'Motivos de llegada' },
  { id: 'direcciones', label: 'Direcciones de entrega' },
];
const PROVEEDOR: Tab[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'en-camino', label: 'En camino' },
  { id: 'en-flit', label: 'En FLIT' },
  { id: 'tramites', label: 'Trámites', badge: 311 },
  { id: 'entregas', label: 'Entregas' },
  { id: 'actas', label: 'Actas', badge: 1 },
  { id: 'direcciones', label: 'Direcciones de entrega' },
];

/** Compañía, carga y modo de la libreta según la vista. */
function estadoDirecciones(): { cia: string; carga: CargaLibreta; modo: ModoLibreta } {
  const base = { cia: 'leasing', carga: 'ok' as CargaLibreta, modo: { tipo: 'lista' } as ModoLibreta };
  switch (VISTA) {
    case 'direcciones-elegir': return { ...base, cia: '' };
    case 'direcciones-cargando': return { ...base, carga: 'cargando' };
    case 'direcciones-error': return { ...base, carga: 'error' };
    case 'direcciones-vacia': return { ...base, cia: 'renting' };
    case 'direcciones-tope': return { ...base, cia: 'transportes' };
    case 'direcciones-editar': return { ...base, modo: { tipo: 'editar', id: 'le-2' } };
    case 'direcciones-desactivar': return { ...base, modo: { tipo: 'desactivar', id: 'le-1' } };
    case 'direcciones-alias-409':
      return {
        ...base,
        modo: {
          tipo: 'nueva', aliasRepetido: true,
          valores: {
            alias: 'sede principal', direccion: 'Calle 10 # 43-20, oficina 502', municipio: 'Loma Verde',
            indicaciones: 'Recepción del piso 5, ventanilla 2', contactoNombre: 'Laura Demo', contactoTelefono: '3000000101', predeterminada: false,
          },
        },
      };
    default: return base;
  }
}

/**
 * Pestaña «Direcciones de entrega»: elegir la compañía y gestionar su libreta. Al proveedor, solo sus compañías (con una
 * sola, viene elegida). La lista de compañías sale de un endpoint que el contrato aún no nombra (P4 de la spec).
 */
function PestanaDirecciones() {
  const inicial = estadoDirecciones();
  const opciones = ES_PROVEEDOR ? COMPANIAS.filter((c) => c.proveedor === PROVEEDOR_SESION) : COMPANIAS;
  const [cia, setCia] = useState(opciones.length === 1 ? opciones[0].id : inicial.cia);
  // Como TabTramites/TabActas: tabla desde lg; por debajo, la lista (la tarjeta del kit partía «Predeterminad/a»).
  const desdeLg = useDesdeLg();
  return (
    <div className="space-y-3">
      <div>
        <h2 className="m-0 text-lg font-bold" style={{ color: 'var(--color-action)' }}>Direcciones de entrega</h2>
        <p className={`mb-0 mt-1 max-w-[80ch] text-sm ${TINTA_2}`}>
          {ES_PROVEEDOR
            ? 'Las direcciones de sus compañías. Se eligen al programar una entrega: la predeterminada viene elegida.'
            : 'Las direcciones de cada compañía. Se eligen al programar una entrega o una salida por paquetería: la predeterminada viene elegida.'}
        </p>
      </div>
      <div className="w-full sm:w-[320px]">
        <FlitSelect label="Compañía" value={cia} onChange={setCia}
          opciones={[...(cia ? [] : [{ valor: '', etiqueta: 'Elija una compañía…' }]), ...opciones.map((c) => ({ valor: c.id, etiqueta: c.nombre }))]} />
      </div>
      <FlitCard>
        {cia ? (
          <LibretaDirecciones key={cia} cia={compania(cia)} puedeGestionar variante={desdeLg ? 'tabla' : 'lista'}
            cargaInicial={cia === inicial.cia ? inicial.carga : 'ok'} modoInicial={cia === inicial.cia ? inicial.modo : { tipo: 'lista' }} />
        ) : (
          <Vacio icono="empresas" texto="Elija una compañía para ver sus direcciones de entrega."
            detalle="Aquí se agregan, se editan, se marca la predeterminada y se desactivan las que ya no se usan." />
        )}
      </FlitCard>
    </div>
  );
}

export default function Consola() {
  const tabs = ES_PROVEEDOR ? PROVEEDOR : OPERACIONES;
  const [tab, setTab] = useState(VISTA.startsWith('direcciones') ? 'direcciones' : 'en-flit');
  // Solo maqueta: con 11 pestañas la activa puede quedar fuera de la franja a 1366; se trae a la vista para la captura.
  useEffect(() => {
    // Tras cargar la fuente: con la de respaldo las pestañas miden menos y la activa «cabía».
    void document.fonts.ready.then(() =>
      document.querySelector('[role="tablist"] [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }, []);
  const explicar = VISTA === 'direcciones' && !ES_PROVEEDOR;

  let cuerpo: ReactNode;
  if (tab === 'direcciones') cuerpo = <PestanaDirecciones />;
  else if (tab === 'en-flit') cuerpo = <EtapaEnFlit />;
  else {
    cuerpo = (
      <FlitEmpty>
        <p className={`m-0 font-semibold ${TINTA_1}`}>Esta pestaña no cambia en B4.</p>
        <p className="m-0">La maqueta dibuja «En FLIT» (con sus dos modales) y «Direcciones de entrega».</p>
      </FlitEmpty>
    );
  }

  return (
    <div className="space-y-4">
      {explicar && <QueEstaViendo />}
      <PageHeaderCard
        title="Logística"
        icono="flito-logistica"
        miga={[]}
        subtitle={ES_PROVEEDOR
          ? 'Trámites, licencias y actas de su operación: de la recogida en el organismo a la entrega firmada.'
          : 'Trámites aprobados a la espera de su licencia de tránsito: de la recogida en el organismo a la entrega firmada.'}
      />
      <Pestanas
        etiqueta="Secciones de Logística"
        activa={tab}
        onElegir={setTab}
        pestanas={tabs.map((t) => ({
          id: t.id,
          nombre: t.badge != null ? `${t.label}, ${t.badge}` : undefined,
          etiqueta: (
            <>
              {t.label}
              {t.badge != null && (
                <span aria-hidden="true" className="acordeon__cuenta !h-6 !min-w-6 text-xs tabular-nums">{t.badge.toLocaleString('es-CO')}</span>
              )}
            </>
          ),
        }))}
      />
      {cuerpo}
    </div>
  );
}
