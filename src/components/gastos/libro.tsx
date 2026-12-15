'use client'

import { Wallet } from 'lucide-react'
import { useActionState, useId, useState } from 'react'
import {
  anularMovimientoAction,
  anularTrasladoAction,
  type EstadoDeFormulario,
} from '@/app/(app)/modulos/gastos/actions'
import { FormError } from '@/components/auth/form-error'
import { Modal } from '@/components/ui/modal'
import { Encabezados, Etiqueta, SinResultados, Tabla, Td, Th } from '@/components/ui/tabla'
import { Vacio } from '@/components/ui/vacio'
import type { CuentaConSaldo, MovimientoDeDinero } from '@/lib/api-types'
import { useAvisoDeExito } from '@/lib/formulario-cliente'
import { ETIQUETA_DE_EGRESO, ETIQUETA_DE_INGRESO } from '@/lib/gastos'
import { LARGO_MINIMO_MOTIVO } from '@/lib/motivos'
import { pesos } from '@/lib/plata'
import { AdjuntarComprobante, VerComprobante } from './comprobante'

const INICIAL: EstadoDeFormulario = {}

/**
 * El libro de dinero — M17.
 *
 * ── Una tabla y no tarjetas ─────────────────────────────────────────────────
 *
 * El libro se recorre comparando filas: «¿cuánto fue el de la luz el mes
 * pasado?», «¿ya cargué este recibo?». Para eso una planilla es mejor
 * herramienta que veinte tarjetas, y es la misma conclusión a la que llegó
 * Seguimientos.
 *
 * ── Qué dice cada fila sola ─────────────────────────────────────────────────
 *
 * Lleva el efecto con signo y la cuenta. Sin el signo habría que deducirlo del
 * tipo, y el tipo está en otra columna: la fila dejaría de leerse de un vistazo,
 * que es para lo único que sirve una tabla densa.
 *
 * ── Quién ve el botón de anular ─────────────────────────────────────────────────
 *
 * Lo decide la página con los permisos de la sesión (D3), y sin decir nada no
 * se muestra: un botón de más es una invitación a un 403. Una pata de traslado
 * se anula con `gastos:trasladar` y el resto con `gastos:anular`, que son los
 * permisos que pide cada ruta de `api/`.
 *
 * El ajuste de un arqueo (`sobrante_de_arqueo` / `faltante_de_arqueo`) no se
 * anula suelto: `api/` lo rechaza con 409, igual que una pata de traslado (D4).
 * Es la resolución de un conteo aprobado, no un movimiento por su cuenta.
 *
 * ── Comprobantes (S4, D5) ───────────────────────────────────────────────────
 *
 * «Ver comprobante» lo ve todo el que ve el libro —el `contador` incluido—: es
 * un enlace al Route Handler BFF, y `api/` decide si lo entrega. «Adjuntar» va
 * con `gastos:crear` —el permiso de crear el egreso— y solo en egresos
 * vigentes sin comprobante. Al `pos` `api/` ya le recorta el libro a la caja
 * menor, así que todo egreso que ve es uno que puede operar.
 */
export function Libro({
  movimientos,
  cuentas = [],
  puedeAnular = false,
  puedeAnularTraslados = false,
  puedeAdjuntar = false,
}: {
  movimientos: MovimientoDeDinero[]
  /** Para nombrar la contraparte de un traslado. Las que no estén quedan como «otra cuenta». */
  cuentas?: CuentaConSaldo[]
  puedeAnular?: boolean
  puedeAnularTraslados?: boolean
  /** `gastos:crear`: adjuntar el comprobante de un egreso que no lo tiene. */
  puedeAdjuntar?: boolean
}) {
  const nombres = new Map(cuentas.map((c) => [c.id, c.nombre]))

  if (movimientos.length === 0) {
    return (
      <Vacio variante="primera-vez" icono={Wallet} titulo="Todavía no hay movimientos">
        Acá van a aparecer los gastos y los ingresos, con la cuenta de la que salió o entró la
        plata. El saldo de cada cuenta es la suma de estas filas.
      </Vacio>
    )
  }

  return (
    <Tabla alto="max-h-[32rem]">
      <Encabezados>
        <Th fija>Cuándo</Th>
        <Th>Concepto</Th>
        <Th>Qué fue</Th>
        <Th>Cuenta</Th>
        <Th>A quién</Th>
        <Th>Monto</Th>
        {/*
          La columna de acciones no lleva rótulo VISIBLE —el botón se nombra
          solo— pero sí uno para lectores de pantalla: una celda de encabezado
          vacía deja la columna sin nombre al navegar la tabla por teclado.
        */}
        <Th>
          <span className="sr-only">Acciones</span>
        </Th>
      </Encabezados>

      <tbody>
        {movimientos.length === 0 ? (
          <SinResultados columnas={7}>Nada en este período.</SinResultados>
        ) : null}

        {movimientos.map((m) => (
          <Fila
            key={m.id}
            movimiento={m}
            contraparte={
              m.cuentaContraparteId ? (nombres.get(m.cuentaContraparteId) ?? null) : null
            }
            puedeAnular={
              esAjusteDeArqueo(m) ? false : m.trasladoId ? puedeAnularTraslados : puedeAnular
            }
            puedeAdjuntar={puedeAdjuntar && m.tipo === 'egreso' && !m.anulado && !m.tieneComprobante}
          />
        ))}
      </tbody>
    </Tabla>
  )
}

function esAjusteDeArqueo(m: MovimientoDeDinero): boolean {
  return m.tipo === 'sobrante_de_arqueo' || m.tipo === 'faltante_de_arqueo'
}

function Fila({
  movimiento: m,
  contraparte,
  puedeAnular,
  puedeAdjuntar,
}: {
  movimiento: MovimientoDeDinero
  contraparte: string | null
  puedeAnular: boolean
  puedeAdjuntar: boolean
}) {
  const sale = m.efecto.startsWith('-')

  return (
    <tr className={m.anulado ? 'opacity-60' : undefined}>
      <Td fija className="aq-cifra whitespace-nowrap">
        {m.ocurridoEl}
      </Td>

      <Td>
        <span className="text-principal">{m.concepto}</span>
        {m.numeroDeFactura ? (
          <span className="aq-cifra ml-2 text-[12px] text-tenue">{m.numeroDeFactura}</span>
        ) : null}
        {/*
          El motivo de la anulación va EN la fila, no en un tooltip: es la
          explicación del descuadre, y es lo que alguien va a venir a leer
          dentro de tres meses (RN-GAS-05).
        */}
        {m.anulado ? (
          <span className="block text-[12px] text-tenue">Anulado: {m.motivoAnulacion}</span>
        ) : null}
      </Td>

      <Td className="whitespace-nowrap">{comoSeLlama(m, contraparte)}</Td>

      <Td className="whitespace-nowrap text-secundario">{m.cuenta}</Td>

      <Td className="text-secundario">{m.proveedor ?? m.beneficiario ?? '—'}</Td>

      {/*
        El monto con su signo. `−` es el menos tipográfico (U+2212) y no un
        guion: alineado con las cifras, un guion se lee como separador.
      */}
      <Td className="aq-cifra whitespace-nowrap font-medium">
        {m.anulado ? (
          <span className="line-through">{pesos(m.monto)}</span>
        ) : (
          <span className={sale ? 'text-principal' : 'text-acento'}>
            {sale ? '−' : '+'}
            {pesos(m.monto)}
          </span>
        )}
      </Td>

      <Td>
        <div className="flex flex-wrap items-center gap-2">
          {m.tieneComprobante ? <VerComprobante movimientoId={m.id} /> : null}
          {puedeAdjuntar ? <AdjuntarComprobante movimiento={m} /> : null}
          {m.anulado ? (
            <Etiqueta tono="neutro">Anulado</Etiqueta>
          ) : !puedeAnular ? null : m.trasladoId ? (
            <AnularTraslado movimiento={m} trasladoId={m.trasladoId} contraparte={contraparte} />
          ) : (
            <Anular movimiento={m} />
          )}
        </div>
      </Td>
    </tr>
  )
}

/**
 * Cómo se lee el tipo. El saldo inicial no tiene subtipo: es su propio hecho.
 *
 * Una pata de traslado nombra la OTRA cuenta: «traslado» solo no dice de dónde
 * vino la plata. Si la contraparte no está entre las cuentas visibles —el `pos`
 * no ve la caja mayor— se dice «otra cuenta» en vez de inventar un nombre.
 */
function comoSeLlama(m: MovimientoDeDinero, contraparte: string | null): string {
  if (m.tipoDeEgreso) return ETIQUETA_DE_EGRESO[m.tipoDeEgreso]
  if (m.tipoDeIngreso) return ETIQUETA_DE_INGRESO[m.tipoDeIngreso]
  if (m.tipo === 'saldo_inicial') return 'Saldo inicial'
  if (m.tipo === 'traslado_salida') return `Traslado a ${contraparte ?? 'otra cuenta'}`
  if (m.tipo === 'traslado_entrada') return `Traslado desde ${contraparte ?? 'otra cuenta'}`
  if (m.tipo === 'sobrante_de_arqueo') return 'Sobrante de arqueo'
  if (m.tipo === 'faltante_de_arqueo') return 'Faltante de arqueo'

  return m.tipo
}

/**
 * Anular — con motivo, y en un modal.
 *
 * El modal y no un `confirm()`: hay que escribir un motivo de al menos diez
 * caracteres, y un diálogo nativo no tiene dónde. Además deja decir qué va a
 * pasar con el saldo antes de confirmar, que es lo que hace la acción
 * entendible: anular un gasto devuelve la plata, anular un ingreso la quita.
 */
function Anular({ movimiento: m }: { movimiento: MovimientoDeDinero }) {
  const [abierto, setAbierto] = useState(false)
  const [estado, accion, enviando] = useActionState(anularMovimientoAction, INICIAL)
  const idError = useId()

  useAvisoDeExito(estado)

  const sale = m.efecto.startsWith('-')

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="aq-boton aq-boton-secundario aq-boton-compacto"
      >
        Anular
      </button>

      <Modal abierto={abierto} cerrar={() => setAbierto(false)} titulo="Anular el movimiento">
        <form action={accion} className="grid gap-4">
          <input type="hidden" name="movimientoId" value={m.id} />

          <div className="grid gap-1">
            <p className="text-[15px] text-principal">
              {m.concepto} — <span className="aq-cifra">{pesos(m.monto)}</span>
            </p>
            {/*
              Qué le va a pasar al saldo, dicho antes de confirmar. Es una
              acción que mueve plata y no se puede deshacer: un movimiento
              anulado no se vuelve a anular ni se reactiva.
            */}
            <p className="text-[13px] text-secundario">
              {sale
                ? `Anularlo devuelve ${pesos(m.monto)} a ${m.cuenta}.`
                : `Anularlo quita ${pesos(m.monto)} de ${m.cuenta}. Si esa plata ya se gastó, el sistema lo va a rechazar.`}
            </p>
          </div>

          <FormError id={idError}>{estado.error}</FormError>

          <label className="aq-etiqueta-campo">
            <span>Por qué se anula</span>
            <textarea
              name="motivo"
              required
              minLength={LARGO_MINIMO_MOTIVO}
              rows={3}
              placeholder="Quedó registrado en la caja equivocada"
              className="aq-campo"
            />
            <span className="text-[12px] font-normal normal-case text-tenue">
              Al menos {LARGO_MINIMO_MOTIVO} caracteres. Es lo que va a explicar el descuadre
              dentro de tres meses.
            </span>
          </label>

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={enviando} className="aq-boton aq-boton-primario">
              {enviando ? 'Anulando…' : 'Anular'}
            </button>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="aq-boton aq-boton-secundario"
            >
              Cancelar
            </button>
          </div>
        </form>
      </Modal>
    </>
  )
}

/**
 * Anular un traslado — desde cualquiera de sus dos patas, y anula las dos.
 *
 * Va por su propia ruta (`/gastos/traslados/:id/anulacion`): la de movimientos
 * rechaza una pata sola con 409, porque dejaría plata aparecida o desaparecida.
 * El modal lo dice antes de confirmar, para que nadie crea que está tocando
 * una sola cuenta.
 */
function AnularTraslado({
  movimiento: m,
  trasladoId,
  contraparte,
}: {
  movimiento: MovimientoDeDinero
  trasladoId: string
  contraparte: string | null
}) {
  const [abierto, setAbierto] = useState(false)
  const [estado, accion, enviando] = useActionState(anularTrasladoAction, INICIAL)
  const idError = useId()

  useAvisoDeExito(estado)

  const sale = m.efecto.startsWith('-')
  const otra = contraparte ?? 'la otra cuenta'
  const [origen, destino] = sale ? [m.cuenta, otra] : [otra, m.cuenta]

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="aq-boton aq-boton-secundario aq-boton-compacto"
      >
        Anular
      </button>

      <Modal abierto={abierto} cerrar={() => setAbierto(false)} titulo="Anular el traslado">
        <form action={accion} className="grid gap-4">
          <input type="hidden" name="trasladoId" value={trasladoId} />

          <div className="grid gap-1">
            <p className="text-[15px] text-principal">
              {m.concepto} — <span className="aq-cifra">{pesos(m.monto)}</span>
            </p>
            <p className="text-[13px] text-secundario">
              Se anula el traslado entero, en las dos cuentas a la vez: {pesos(m.monto)} vuelven
              a {origen} y salen de {destino}. Si esa plata ya se gastó, el sistema lo va a
              rechazar.
            </p>
          </div>

          <FormError id={idError}>{estado.error}</FormError>

          <label className="aq-etiqueta-campo">
            <span>Por qué se anula</span>
            <textarea
              name="motivo"
              required
              minLength={LARGO_MINIMO_MOTIVO}
              rows={3}
              placeholder="Quedó hacia la caja equivocada"
              className="aq-campo"
            />
            <span className="text-[12px] font-normal normal-case text-tenue">
              Al menos {LARGO_MINIMO_MOTIVO} caracteres. Queda en las dos filas del libro.
            </span>
          </label>

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={enviando} className="aq-boton aq-boton-primario">
              {enviando ? 'Anulando…' : 'Anular el traslado'}
            </button>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="aq-boton aq-boton-secundario"
            >
              Cancelar
            </button>
          </div>
        </form>
      </Modal>
    </>
  )
}
