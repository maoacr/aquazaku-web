import type { CajaDelDia as DatosDeLaCaja } from '@/lib/api-types'
import { pesos } from '@/lib/plata'

/**
 * La caja del día — RN-GAS-21.
 *
 * ── Por qué los dos lados se muestran juntos ────────────────────────────────
 *
 * Son dos preguntas distintas y el cierre necesita las dos:
 *
 *   - **Vendido**: cuánto se vendió hoy, crédito incluido.
 *   - **Entró**: cuánta plata entró hoy, y a qué cuenta.
 *
 * Mostrar una sola obliga a reconstruir la otra de memoria, y ahí nacen las
 * conclusiones falsas: «vendí 300 y en el cajón hay 180, falta plata» — cuando
 * 120 se vendieron a crédito. Poniéndolas lado a lado, la diferencia se explica
 * sola.
 *
 * ── Un día sin movimiento sigue mostrando la estructura ────────────────────
 *
 * La primera versión reemplazaba las dos columnas por una frase cuando todo
 * estaba en cero, con el argumento de que seis ceros alineados son ruido. El
 * argumento era malo: la tarjeta se abre al cerrar la caja, y la primera vez
 * que alguien la abre en un día tranquilo no puede saber qué contesta. Esconder
 * la estructura ahorra ruido y cuesta entender, y entender se paga una sola vez.
 *
 * ── Y por qué el crédito se muestra aunque no sea plata ─────────────────────
 *
 * Es justamente el número que explica la brecha. Omitirlo dejaría dos totales
 * distintos sin nada en el medio que los concilie, que es peor que no mostrar
 * ninguno.
 */
export function CajaDelDia({ caja }: { caja: DatosDeLaCaja }) {
  const sinMovimiento = caja.vendido.total === '0.00' && caja.entro.total === '0.00'

  return (
    <section className="aq-tarjeta grid gap-4 p-5">
      <div>
        <h2 className="aq-titulo-tarjeta text-principal">La caja del día</h2>
        <p className="mt-1 text-[13px] text-tenue">
          Lo que se vendió y lo que de verdad entró. No son el mismo número: una venta a
          crédito se vende hoy y se cobra otro día.
        </p>
      </div>

      {sinMovimiento ? (
        <p className="text-[14px] text-secundario">
          Todavía no hay ventas ni plata que haya entrado hoy.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1">
            <span className="aq-micro text-tenue">Vendido</span>
            <strong className="text-[22px] text-principal">{pesos(caja.vendido.total)}</strong>
            <dl className="mt-1 grid gap-0.5 text-[13px] text-secundario">
              <Renglon etiqueta="En efectivo" monto={caja.vendido.enEfectivo} />
              <Renglon etiqueta="Por transferencia" monto={caja.vendido.porTransferencia} />
              <Renglon etiqueta="A crédito" monto={caja.vendido.aCredito} />
            </dl>
          </div>

          <div className="grid gap-1">
            <span className="aq-micro text-tenue">Entró</span>
            <strong className="text-[22px] text-principal">{pesos(caja.entro.total)}</strong>
            <dl className="mt-1 grid gap-0.5 text-[13px] text-secundario">
              <Renglon etiqueta="De ventas de hoy" monto={caja.entro.deVentasDelDia} />
              <Renglon
                etiqueta="De abonos de créditos"
                monto={caja.entro.deAbonosDeCreditos}
              />
            </dl>
          </div>
        </div>

        {caja.entro.porCuenta.length > 0 ? (
          <div className="grid gap-1 border-t border-borde pt-3">
            <span className="aq-micro text-tenue">A qué cuenta entró</span>
            <dl className="grid gap-0.5 text-[13px] text-secundario">
              {caja.entro.porCuenta.map((cuenta) => (
                <Renglon key={cuenta.cuentaId} etiqueta={cuenta.nombre} monto={cuenta.monto} />
              ))}
            </dl>
          </div>
        ) : null}

        {/*
          ── El descuadre va con lo que hay que hacer, no solo con el dato ──

          Un aviso que dice «no cuadra» y nada más es una nota al pie. Lo que
          importa es qué significa: hay una venta cobrada sin su movimiento en
          el libro, y el saldo de la cuenta está mostrando menos plata de la
          que hay.

          Es lo esperado en días anteriores al 15-dic-2026, que no tienen
          recaudo a propósito, y por eso el texto lo dice en vez de dejar que
          alguien salga a buscar un error que no existe.
        */}
        {caja.cuadra ? null : (
          <p className="border-t border-borde pt-3 text-[13px] text-alerta-texto">
            Lo vendido en efectivo y por transferencia no coincide con lo que entró por
            ventas de hoy. Hay una venta cobrada que no dejó movimiento en el libro, así
            que el saldo de esa cuenta muestra menos plata de la que hay. En días
            anteriores al 15 de diciembre de 2026 es lo normal: esas ventas nunca
            escribieron su recaudo.
          </p>
        )}
    </section>
  )
}

function Renglon({ etiqueta, monto }: { etiqueta: string; monto: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt>{etiqueta}</dt>
      <dd className="tabular-nums text-principal">{pesos(monto)}</dd>
    </div>
  )
}
