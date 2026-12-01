// FLITO — Bolsas (Feature #11120, HU #11127–#11130; reestructurado en la #11210; catálogo en la #13901).
//
// UNA sola vista: los KPI encabezan la pantalla y debajo van dos acordeones, compañías y tránsitos.
// El detalle se abre en un modal por encima, para no perder el sitio al revisar uno tras otro.
//
// HU #13901 (spec `docs/ux/flito-bolsas.md`): «Crear bolsa» es la ÚNICA primaria y vive en la
// cabecera; abre el formulario único (`BolsaForm`), que pregunta primero el alcance. El selector de
// periodo se muda al detalle, que es el único sitio donde importa. El buscador manda el texto en el
// body de `POST /buscar` y nunca en la URL (Ley 1581).
//
// HU #13908: la bolsa de tránsito vive en el mismo catálogo. El formulario único la crea y la edita, y
// su detalle (`BolsaDetalleTransito`) trae su propio modal y su región desplazable.
//
// Bug #14815: una compañía puede tener varias bolsas; el listado y las alertas abren cada una por su id, y
// el nombre que viaja a la cabecera del detalle es el completo («<Compañía> · <bolsa>» si difieren).
//
// La página coordina qué se está mirando y reparte: el tablero, el formulario y los detalles traen
// sus propios datos.
//
// El acceso está cerrado por función (`bolsas.bolsa.ver`), igual que el router de la API: aquí se ve
// el dinero del cliente.

import { useCallback, useState } from 'react';
import { useAuth } from '../lib/auth';
import { nombreCompletoBolsa } from '../lib/bolsas';
import NoAccess from '../components/NoAccess';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import GradientButton from '../components/flit/GradientButton';
import { Icono } from '../components/flit/kit/Icono';
import BolsaDetalleCompania, { type EntradaDetalle } from '../components/flito/BolsaDetalleCompania';
import BolsaForm from '../components/flito/BolsaForm';
import BolsaDetalleTransito from '../components/flito/BolsaTransito';
import BolsasTablero from '../components/flito/BolsasTablero';

export default function FlitoBolsas() {
  const { hasFuncion } = useAuth();
  // El gate va aquí y no solo en el router: con la página pero sin la función de ver la bolsa, la
  // pantalla cargaría para soltar 403 seguidos en vez de decir que no hay acceso. HU #12872: es la
  // función de la guarda (`bolsas.bolsa.ver`), no el nombre del rol.
  if (!hasFuncion('bolsas.bolsa.ver')) return <NoAccess page="flito_bolsas" />;
  return <Bolsas />;
}

/** Qué formulario de alta está abierto. `companiaInicial` viene de «Crea la bolsa primero» (AC6). */
type Alta = { companiaInicial: number | null } | null;

function Bolsas() {
  const { hasFuncion } = useAuth();
  const [nonce, setNonce] = useState(0);
  const recargar = useCallback(() => setNonce((n) => n + 1), []);

  const [detalle, setDetalle] = useState<{ entrada: EntradaDetalle; nombre: string } | null>(null);
  const [detalleTransito, setDetalleTransito] = useState<{ id: string; nombre: string } | null>(null);
  const [alta, setAlta] = useState<Alta>(null);

  // AC7: sin la función, el botón NO se pinta (no se deshabilita).
  const puedeCrear = hasFuncion('bolsas.bolsa.crear') || hasFuncion('bolsas.transito.crear');
  const puedeCrearCompania = hasFuncion('bolsas.bolsa.crear');
  const abrirAlta = useCallback((companiaInicial: number | null = null) => {
    setDetalle(null);
    setDetalleTransito(null);
    setAlta({ companiaInicial });
  }, []);

  return (
    <div className="space-y-4">
      <PageHeaderCard
        title="Bolsas"
        icono="flito-bolsas"
        subtitle="El saldo que cada cliente tiene precargado y el que FLIT mantiene en las secretarías."
        actions={puedeCrear ? (
          <GradientButton type="button" onClick={() => abrirAlta()}>
            <Icono nombre="mas" size={18} />
            Crear bolsa
          </GradientButton>
        ) : undefined}
      />

      <BolsasTablero
        nonce={nonce}
        onCrear={puedeCrear ? () => abrirAlta() : null}
        onVerBolsa={(b) => setDetalle({ entrada: { bolsaId: b.id }, nombre: b.nombre })}
        onVerTransito={setDetalleTransito}
      />

      {detalle !== null && (
        <BolsaDetalleCompania
          entrada={detalle.entrada}
          nombre={detalle.nombre}
          onClose={() => setDetalle(null)}
          onCambio={recargar}
          onCrearBolsa={puedeCrearCompania ? (companiaId) => abrirAlta(companiaId) : null}
        />
      )}

      {detalleTransito !== null && (
        // Sin bloque #13407: el expediente documental es solo de compañía.
        <BolsaDetalleTransito
          key={detalleTransito.id}
          bolsaId={detalleTransito.id}
          nombre={detalleTransito.nombre}
          onClose={() => setDetalleTransito(null)}
          onCambio={recargar}
          onVerBolsa={setDetalleTransito}
        />
      )}

      {alta !== null && (
        <BolsaForm
          companiaInicial={alta.companiaInicial}
          onClose={() => setAlta(null)}
          onGuardada={(b) => {
            setAlta(null);
            recargar();
            if (b.alcance === 'transito') setDetalleTransito({ id: b.id, nombre: b.nombre });
            else setDetalle({ entrada: { bolsaId: b.id }, nombre: nombreCompletoBolsa(b.nombre, b.companiaNombre) });
          }}
          onVerBolsa={(bolsaId) => {
            setAlta(null);
            setDetalle({ entrada: { bolsaId }, nombre: 'Bolsa' });
          }}
        />
      )}
    </div>
  );
}
