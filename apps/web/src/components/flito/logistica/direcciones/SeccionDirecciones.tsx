// Épica #15021 (B4-UI, fase 2) — pestaña «Direcciones de entrega» de la consola de Logística (UX
// `docs/ux/logistica-direcciones-15021.md` §2 y D2; maqueta `docs/ux/maquetas/epica-15021-direcciones/Consola.tsx`).
// Arriba, el selector «Compañía» (`GET …/direcciones/companias`: el proveedor solo ve las suyas y, si tiene una, viene
// elegida); debajo, la libreta de esa compañía en variante `tabla` (tabla desde `lg`, lista por debajo).
//
// Autónoma a propósito: B5U la llevó al menú «Configuración › Direcciones de entrega», junto con «Motivos de llegada».
// No depende de nada de la consola salvo `esProveedor` y `onSinAcceso` (un 403 al leer la quita del menú). Allí la
// cabecera es la de la sub-vista (`conCabecera={false}`): el nombre y la línea de la entrada.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompaniaDireccionesDto } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { useAuth } from '../../../../lib/auth';
import { ErrorVista, Vacio } from '../../../flit/Cargador';
import FlitSelect from '../../../flit/FlitSelect';
import { FlitCard } from '../../../flit/flitPageKit';
import { TINTA_2 } from '../hoy/piezasHoy';
import LibretaDirecciones from './LibretaDirecciones';
import { direccionesApi } from './direccionesApi';
import { COPY_DIRECCIONES as C, FN_DIRECCIONES } from './direccionesUi';

type Carga = 'cargando' | 'error' | 'ok';

export default function SeccionDirecciones({ esProveedor, onSinAcceso, conCabecera = true }: {
  esProveedor: boolean;
  /** Un 403 al leer (compañías o libreta): la consola la quita del menú «Configuración». */
  onSinAcceso: () => void;
  /** `false` en la sub-vista de «Configuración», que ya trae título y línea. */
  conCabecera?: boolean;
}) {
  const { hasFuncion } = useAuth();
  const [carga, setCarga] = useState<Carga>('cargando');
  const [companias, setCompanias] = useState<CompaniaDireccionesDto[]>([]);
  const [cia, setCia] = useState('');
  const pedido = useRef(0);
  const sinAcceso = useRef(onSinAcceso);
  sinAcceso.current = onSinAcceso;

  const cargar = useCallback(() => {
    const n = ++pedido.current;
    setCarga('cargando');
    direccionesApi.companias()
      .then((r) => {
        if (n !== pedido.current) return;
        setCompanias(r);
        setCarga('ok');
        // Con una sola compañía (el proveedor con una), viene elegida.
        setCia((actual) => (r.some((c) => String(c.id) === actual) ? actual : r.length === 1 ? String(r[0].id) : ''));
      })
      .catch((e: unknown) => {
        if (n !== pedido.current) return;
        if (e instanceof ApiError && e.status === 403) { sinAcceso.current(); return; }
        setCarga('error');
      });
  }, []);

  useEffect(() => {
    cargar();
    return () => { pedido.current += 1; };
  }, [cargar]);

  const elegida = companias.find((c) => String(c.id) === cia) ?? null;
  const sinCompanias = carga === 'ok' && companias.length === 0;
  const mensaje = carga === 'cargando' ? 'Cargando las compañías…'
    : carga === 'error' ? 'No se cargaron las compañías.'
      : sinCompanias ? (esProveedor ? 'Su empresa aún no tiene compañías asignadas.' : 'Todavía no hay compañías.') : null;

  return (
    <section aria-labelledby={conCabecera ? 'titulo-direcciones-entrega' : undefined} className="space-y-3">
      {conCabecera && (
        <div>
          <h2 id="titulo-direcciones-entrega" className="m-0 text-lg font-bold text-[color:var(--color-action)]">Direcciones de entrega</h2>
          <p className={`mb-0 mt-1 max-w-[80ch] text-sm ${TINTA_2}`}>{esProveedor ? C.consolaProveedor : C.consola}</p>
        </div>
      )}
      <div className="w-full sm:w-[320px]">
        <FlitSelect label="Compañía" value={cia} onChange={setCia} disabled={carga !== 'ok' || sinCompanias}
          mensaje={mensaje} fallo={carga === 'error'}
          opciones={[
            ...(cia ? [] : [{ valor: '', etiqueta: 'Elija una compañía…' }]),
            ...companias.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })),
          ]} />
      </div>
      <FlitCard>
        {elegida ? (
          <LibretaDirecciones key={elegida.id} companiaId={elegida.id} companiaNombre={elegida.nombre} variante="tabla"
            puedeGestionar={hasFuncion(FN_DIRECCIONES.gestionar)} onSinAcceso={onSinAcceso} />
        ) : carga === 'cargando' ? (
          <div role="status" aria-label="Cargando las compañías" data-kit="esqueleto" className="space-y-3">
            <div className="kit-esqueleto h-5 w-72 max-w-full" />
            <div className="kit-esqueleto h-9 w-full opacity-60" />
            {[0, 1].map((i) => <div key={i} className="kit-esqueleto h-12 w-full opacity-60" />)}
          </div>
        ) : carga === 'error' ? (
          <ErrorVista texto="No pudimos cargar las compañías. Revise su conexión e inténtelo de nuevo." onReintentar={cargar} />
        ) : sinCompanias ? (
          <Vacio icono="empresas" texto={esProveedor ? 'Su empresa aún no tiene compañías asignadas.' : 'Todavía no hay compañías.'}
            detalle="Cuando haya una, aquí se agregan y se editan sus direcciones de entrega." />
        ) : (
          <Vacio icono="empresas" texto="Elija una compañía para ver sus direcciones de entrega."
            detalle="Aquí se agregan, se editan, se marca la predeterminada y se desactivan las que ya no se usan." />
        )}
      </FlitCard>
    </section>
  );
}
