// Entrada de Operaciones desde Clientes (Épica #15021, B4). DESCARTABLE: no es producto.
// Destino: `components/clientes/ServiciosCliente.tsx` → `ModalCliente`: una pestaña más, «Direcciones de entrega», al
// final de las que ya tiene («Datos y servicios», «Datos fiscales», «Tarifas», «Torre de control», «Envío de soportes»).
// Se pinta con `logistica.direcciones.ver`; sin `…gestionar`, la libreta es de solo lectura. Guarda sola, dirección por
// dirección (como «Envío de soportes»): no pasa por el «Guardar cambios» de «Datos y servicios» (D1 de la spec).
// El fondo (la lista de Clientes) es solo decorado: la página real no cambia.
import { useEffect, useState } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import FlitModal from '@/components/flit/FlitModal';
import { FlitCard, FlitPillButton, FlitPillGroup, FlitTable, FlitTh, FlitTr } from '@/components/flit/flitPageKit';
import LibretaDirecciones from './LibretaDirecciones';
import { TINTA_1, TINTA_2 } from './piezas';
import { COMPANIAS, compania, nombreProveedor } from './mocks';

const PILLS = ['Datos y servicios', 'Datos fiscales', 'Tarifas', 'Torre de control', 'Envío de soportes', 'Direcciones de entrega'];

export default function PaginaClientes() {
  const [pill, setPill] = useState('Direcciones de entrega');
  const [abierto, setAbierto] = useState(true);
  const cia = compania('leasing');
  // Solo maqueta: la sexta pestaña no cabe en el modal de 672 px y se desliza (como hoy «Envío de soportes»); en la
  // captura se trae a la vista la activa. En producto el modal abre en «Datos y servicios».
  useEffect(() => {
    void document.fonts.ready.then(() =>
      document.querySelector('[role="dialog"] [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }, []);
  return (
    <div className="space-y-4">
      <PageHeaderCard title="Clientes y proveedores" icono="flito-clientes" miga={[]}
        subtitle="Compañías con los servicios que gestiona FLITO y sus tarifas negociadas, y los proveedores de SOAT y de logística." />
      <FlitCard>
        <FlitTable label="Compañías">
          <thead><FlitTr><FlitTh>Compañía</FlitTh><FlitTh>Ciudad</FlitTh><FlitTh>Logística</FlitTh></FlitTr></thead>
          <tbody>
            {COMPANIAS.map((c) => (
              <FlitTr key={c.id}>
                <td className={`px-4 py-2.5 text-sm ${TINTA_1}`}>{c.nombre}</td>
                <td className={`px-4 py-2.5 text-sm ${TINTA_2}`}>{c.municipio ?? '—'}</td>
                <td className={`px-4 py-2.5 text-sm ${TINTA_2}`}>{nombreProveedor(c.proveedor)}</td>
              </FlitTr>
            ))}
          </tbody>
        </FlitTable>
      </FlitCard>
      {abierto && (
        <FlitModal title={`Editar · ${cia.nombre}`} icono="empresas" wide onClose={() => setAbierto(false)}>
          <div className="space-y-4">
            <FlitPillGroup>
              {PILLS.map((p) => (
                <FlitPillButton key={p} active={pill === p} pressed={pill === p} onClick={() => setPill(p)}>
                  <span style={{ textTransform: 'none' }}>{p}</span>
                </FlitPillButton>
              ))}
            </FlitPillGroup>
            {pill === 'Direcciones de entrega' ? (
              <section aria-labelledby="ficha-direcciones-titulo" className="space-y-3">
                <h3 id="ficha-direcciones-titulo" className={`m-0 text-sm font-semibold ${TINTA_1}`}>Direcciones de entrega</h3>
                <LibretaDirecciones cia={cia} puedeGestionar variante="lista" />
              </section>
            ) : (
              <p className={`m-0 text-sm ${TINTA_2}`}>Esta pestaña no cambia en B4.</p>
            )}
          </div>
        </FlitModal>
      )}
    </div>
  );
}
