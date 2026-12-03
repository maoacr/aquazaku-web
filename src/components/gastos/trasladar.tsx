'use client'

import { ArrowLeftRight } from 'lucide-react'
import { useActionState, useEffect, useId, useRef, useState } from 'react'
import { type EstadoDeFormulario, trasladarAction } from '@/app/(app)/modulos/gastos/actions'
import { FormError } from '@/components/auth/form-error'
import { Modal } from '@/components/ui/modal'
import type { CuentaConSaldo } from '@/lib/api-types'
import { useAvisoDeExito, useSelectResistenteAlReset } from '@/lib/formulario-cliente'
import { aCentavos, pesos } from '@/lib/plata'

const INICIAL: EstadoDeFormulario = {}

/**
 * Trasladar entre cuentas — M17, tramo 2 (S2).
 *
 * Bajar plata de la caja mayor a la menor, consignar el efectivo, sacar del
 * banco. No es un gasto ni un ingreso: el negocio no tiene un peso más ni uno
 * menos, por eso tiene su propio botón y no es un tipo de gasto.
 *
 * Mismo gesto que «Registrar pago»: un botón al lado de los saldos y un modal
 * que monta el formulario solo cuando está abierto.
 */
export function Trasladar({
  cuentas,
  hoy,
}: {
  cuentas: CuentaConSaldo[]
  /** La fecha de la PLANTA, calculada en el servidor. */
  hoy: string
}) {
  const [abierto, setAbierto] = useState(false)
  const activas = cuentas.filter((c) => c.activa)
  const conSaldo = activas.filter((c) => aCentavos(c.saldo) > 0)
  const sePuede = conSaldo.length > 0 && activas.length > 1

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        disabled={!sePuede}
        className="aq-boton aq-boton-secundario justify-self-start"
      >
        <ArrowLeftRight aria-hidden className="size-4" />
        Trasladar
      </button>

      <Modal abierto={abierto} cerrar={() => setAbierto(false)} titulo="Trasladar entre cuentas">
        <Formulario
          origenes={conSaldo}
          activas={activas}
          hoy={hoy}
          cerrar={() => setAbierto(false)}
        />
      </Modal>
    </>
  )
}

function Formulario({
  origenes,
  activas,
  hoy,
  cerrar,
}: {
  origenes: CuentaConSaldo[]
  activas: CuentaConSaldo[]
  hoy: string
  cerrar: () => void
}) {
  const [estado, accion, enviando] = useActionState(trasladarAction, INICIAL)
  const idError = useId()

  /* Selects controlados por el mismo motivo que en `registrar-gasto.tsx`. */
  const [origenId, setOrigenId] = useState('')
  const [destinoId, setDestinoId] = useState('')
  const refOrigen = useSelectResistenteAlReset(origenId)
  const refDestino = useSelectResistenteAlReset(destinoId)

  useAvisoDeExito(estado)

  /* Cerrar solo con éxito — ver el comentario en `registrar-gasto.tsx`. */
  const ultimoCerrado = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!estado.token || estado.token === ultimoCerrado.current) return

    ultimoCerrado.current = estado.token
    cerrar()
  }, [estado.token, cerrar])

  const origen = origenes.find((c) => c.id === origenId)
  /* El destino no ofrece el origen: `api/` lo rechazaría (misma cuenta). */
  const destinos = activas.filter((c) => c.id !== origenId)

  return (
    <form action={accion} className="grid gap-4">
      <p className="text-[13px] text-tenue">
        Plata que pasa de una cuenta a otra. No es un gasto: sale de una y entra en la otra, y
        el total del negocio no cambia.
      </p>

      <FormError id={idError}>{estado.error}</FormError>

      <label className="aq-etiqueta-campo">
        <span>De qué cuenta sale</span>
        <select
          ref={refOrigen}
          name="cuentaOrigenId"
          required
          value={origenId}
          onChange={(e) => {
            setOrigenId(e.target.value)
            if (e.target.value === destinoId) setDestinoId('')
          }}
          className="aq-campo"
        >
          <option value="">Elija una cuenta…</option>
          {origenes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre} — {pesos(c.saldo)}
            </option>
          ))}
        </select>
        {origen ? (
          <span className="text-[12px] font-normal normal-case text-tenue">
            Tiene {pesos(origen.saldo)}. Un traslado no puede dejarla en negativo.
          </span>
        ) : null}
      </label>

      <label className="aq-etiqueta-campo">
        <span>A qué cuenta entra</span>
        <select
          ref={refDestino}
          name="cuentaDestinoId"
          required
          value={destinoId}
          onChange={(e) => setDestinoId(e.target.value)}
          className="aq-campo"
        >
          <option value="">Elija una cuenta…</option>
          {destinos.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap items-end gap-4">
        <label className="aq-etiqueta-campo w-40">
          <span>Cuánto</span>
          <input
            name="monto"
            required
            inputMode="decimal"
            placeholder="300000"
            className="aq-campo aq-cifra"
          />
        </label>

        <label className="aq-etiqueta-campo min-w-[11rem] flex-1">
          <span>Cuándo se movió</span>
          <input
            type="date"
            name="ocurridoEl"
            required
            defaultValue={hoy}
            max={hoy}
            className="aq-campo aq-cifra"
          />
        </label>
      </div>

      <label className="aq-etiqueta-campo">
        <span>Concepto</span>
        <input
          name="concepto"
          required
          minLength={3}
          placeholder="Base de la caja menor para la semana"
          className="aq-campo"
        />
      </label>

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={enviando} className="aq-boton aq-boton-primario">
          {enviando ? 'Trasladando…' : 'Hacer el traslado'}
        </button>
        <button type="button" onClick={cerrar} className="aq-boton aq-boton-secundario">
          Cancelar
        </button>
      </div>
    </form>
  )
}
