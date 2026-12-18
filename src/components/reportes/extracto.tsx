import { CalendarSearch } from 'lucide-react'
import { Cifra } from '@/components/stock/cifra'
import { Vacio } from '@/components/ui/vacio'
import type { Extracto, MovimientoDePlata } from '@/lib/api-types'
import { pesos } from '@/lib/plata'
import { type Columna, columnasVisibles } from './columnas'

/**
 * El extracto de movimientos — RN-CON-03, 04 y 06.
 *
 * Los cinco movimientos de plata en una sola tabla. Quien concilia un mes
 * necesita ver el movimiento completo; cinco listas separadas lo obligan a
 * reconstruirlo a mano, que es lo que hace hoy.
 */

export function TablaDeExtracto({
  extracto,
  columnas,
}: {
  extracto: Extracto
  /** Lo que el contador eligió llevarse. Sin nada elegido, las de siempre. */
  columnas?: string
}) {
  if (extracto.movimientos.length === 0) {
    return (
      <Vacio
        variante="sin-resultados"
        icono={CalendarSearch}
        titulo="No hubo movimientos en ese rango"
        hrefSinFiltros="/modulos/reportes"
      >
        Pruebe con otras fechas, o quite el filtro de tipo.
      </Vacio>
    )
  }

  const visibles = columnasVisibles(columnas)

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="border-b border-sutil text-left">
            {visibles.map((c) => (
              <th
                key={c.clave}
                className={`aq-micro py-2 pr-4 text-tenue ${c.numerica ? 'text-right' : ''}`}
              >
                {c.etiqueta}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {extracto.movimientos.map((m) => (
            <Fila key={`${m.tipo}-${m.documentoId}`} movimiento={m} columnas={visibles} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Fila({ movimiento: m, columnas }: { movimiento: MovimientoDePlata; columnas: Columna[] }) {
  return (
    <tr className="border-b border-sutil/50">
      {columnas.map((c) => (
        <td
          key={c.clave}
          className={
            c.numerica
              ? `aq-cifra py-2 pr-4 text-right tabular-nums ${
                  m.signo === 1 ? 'text-principal' : 'text-alerta'
                }`
              : 'py-2 pr-4 text-secundario'
          }
        >
          {/* El separador de miles y el menos tipográfico son decoración de
              pantalla: en el CSV va el monto crudo con sus dos decimales y el
              guion ASCII, que es lo único que una hoja de cálculo lee como
              número. La columna numérica es siempre la del monto, así que
              `pesos` nunca recibe un texto. */}
          {c.numerica ? pesos(c.valor(m)).replace('-', '\u2212') : c.valor(m)}
        </td>
      ))}
    </tr>
  )
}

/**
 * Los totales — RN-CON-03, RN-GAS-21.
 *
 * ── Dos bases, dos juegos de totales ───────────────────────────────────────
 *
 * Lo facturado y la plata que se movió son preguntas distintas y acá se
 * muestran aparte. Mezclarlas era el defecto: la venta a crédito sumaba como
 * entrada el día que se facturó, y su cobro sumaba otra vez el día que entró.
 *
 * ── Y ya no hay aviso de descuadre ─────────────────────────────────────────
 *
 * Había uno, rojo, atado a un booleano `cuadra` del servidor. Ese booleano
 * comparaba dos cifras calculadas sobre el mismo conjunto de filas, así que
 * nunca pudo dar `false` — un aviso que no puede encenderse es peor que
 * ninguno, porque ocupa el lugar del que sí haría falta. El cuadre de verdad es
 * contra el libro de dinero, plata contra plata, y no vive en esta pantalla.
 */
export function Totales({ extracto }: { extracto: Extracto }) {
  const { totales } = extracto

  return (
    <div className="grid gap-4">
      {/*
        ── Las dos bases, separadas — RN-GAS-21 ──────────────────────────────

        Arriba lo que se facturó, abajo la plata que se movió. Eran un solo
        juego de tres tarjetas —«Entró», «Salió», «Neto»— que sumaba las dos
        bases en el mismo número: la venta a crédito entraba como entrada y su
        cobro también, así que la misma plata se contaba dos veces.
      */}
      <div className="grid gap-2">
        <p className="aq-micro text-tenue">Lo facturado en el período</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {/*
            ── Un total más chico tiene que decir por qué — RN-CON-11 ────────

            Lo devuelto se resta de lo facturado, así que «Se facturó» puede no
            coincidir con la suma de las ventas de la tabla de abajo. Sin la
            nota, esa diferencia parece un error del reporte y manda a alguien
            a sumar a mano.
          */}
          <Tarjeta
            titulo="Se facturó"
            monto={totales.devengado.ingresos}
            {...(Number(totales.devengado.devoluciones) > 0
              ? { nota: `neto de ${pesos(totales.devengado.devoluciones)} devueltos` }
              : {})}
          />
          <Tarjeta
            titulo="Se causó"
            monto={totales.devengado.egresos}
            nota="compras a proveedores"
          />
          <Tarjeta titulo="Margen" monto={totales.devengado.resultado} destacado />
        </div>
      </div>

      <div className="grid gap-2">
        <p className="aq-micro text-tenue">La plata que se movió</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Tarjeta titulo="Entró" monto={totales.caja.entradas} />
          <Tarjeta titulo="Salió" monto={totales.caja.salidas} />
          <Tarjeta titulo="Neto de caja" monto={totales.caja.neto} destacado />
        </div>
      </div>

      <div className="aq-tarjeta grid gap-2 p-4">
        <p className="aq-micro text-tenue">Cómo entró la plata</p>
        <dl className="grid gap-1 sm:grid-cols-3">
          <Renglon etiqueta="Efectivo" monto={totales.caja.porMedioDePago.efectivo} />
          <Renglon etiqueta="Transferencia" monto={totales.caja.porMedioDePago.transferencia} />
          {/*
            El crédito ya no está entre los medios de entrada: una venta a
            crédito no hace entrar plata, la promete. Va aparte, y dice de qué
            total sale — de lo facturado, no de lo que entró.
          */}
          <Renglon etiqueta="Falta cobrar de lo facturado" monto={totales.devengado.aCredito} />
        </dl>
      </div>
    </div>
  )
}

function Tarjeta({
  titulo,
  monto,
  destacado,
  nota,
}: {
  titulo: string
  monto: string
  destacado?: boolean
  /** De qué está hecho el número. Va debajo, en letra chica. */
  nota?: string
}) {
  return (
    <div className="aq-tarjeta grid gap-1 p-4">
      <p className="aq-micro text-tenue">{titulo}</p>
      <Cifra tamano={destacado ? 'grande' : 'cuerpo'}>{pesos(monto)}</Cifra>
      {nota ? <p className="text-[12.5px] text-tenue">{nota}</p> : null}
    </div>
  )
}

function Renglon({ etiqueta, monto }: { etiqueta: string; monto: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 sm:block">
      <dt className="text-[13px] text-tenue">{etiqueta}</dt>
      <dd className="aq-cifra text-[15px] text-principal tabular-nums">{pesos(monto)}</dd>
    </div>
  )
}
