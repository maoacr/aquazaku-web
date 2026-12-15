'use client'

import { ClipboardCheck } from 'lucide-react'
import { useActionState, useEffect, useId, useRef, useState } from 'react'
import { contarLaCajaAction, type EstadoDeFormulario } from '@/app/(app)/modulos/gastos/actions'
import { FormError } from '@/components/auth/form-error'
import { Modal } from '@/components/ui/modal'
import type { CuentaConSaldo } from '@/lib/api-types'
import { useAvisoDeExito, useSelectResistenteAlReset } from '@/lib/formulario-cliente'
import { aCentavos, aMonto, pesos } from '@/lib/plata'

const INICIAL: EstadoDeFormulario = {}

/** Solo las cajas se arquean: el banco tiene extracto, no billetes (D4, A2). */
const ES_CAJA = new Set<CuentaConSaldo['tipo']>(['caja_menor', 'caja_mayor'])

/**
 * Contar una caja — M17, tramo 2 (S3, D4).
 *
 * Contar la plata física y compararla con el libro. La diferencia se ve ANTES
 * de enviar, para que quien cuenta pueda volver a contar si el número le
 * sorprende, en vez de mandar un faltante que era un billete en otro cajón.
 *
 * Las cajas que ofrece salen de las cuentas que `api/` ya devolvió recortadas:
 * al `pos` solo le llega la caja menor (D1), así que solo puede contar la caja esa.
 * El banco no aparece nunca: `api/` lo rechazaría con un 422.
 */
export function ContarLaCaja({
  cuentas,
  hoy,
}: {
  cuentas: CuentaConSaldo[]
  /** La fecha de la PLANTA, calculada en el servidor. */
  hoy: string
}) {
  const [abierto, setAbierto] = useState(false)
  const cajas = cuentas.filter((c) => c.activa && ES_CAJA.has(c.tipo))

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        disabled={cajas.length === 0}
        className="aq-boton aq-boton-secundario justify-self-start"
      >
        <ClipboardCheck aria-hidden className="size-4" />
        Contar la caja
      </button>

      <Modal abierto={abierto} cerrar={() => setAbierto(false)} titulo="Contar una caja">
        <Formulario cajas={cajas} hoy={hoy} cerrar={() => setAbierto(false)} />
      </Modal>
    </>
  )
}

/** Lo contado como centavos, o `null` mientras no sea un número. */
function centavosContados(texto: string): number | null {
  const limpio = texto.trim()
  if (limpio === '' || !Number.isFinite(Number(limpio))) return null

  return aCentavos(limpio)
}

function Formulario({
  cajas,
  hoy,
  cerrar,
}: {
  cajas: CuentaConSaldo[]
  hoy: string
  cerrar: () => void
}) {
  const [estado, accion, enviando] = useActionState(contarLaCajaAction, INICIAL)
  const idError = useId()

  /* Select controlado por el mismo motivo que en `registrar-gasto.tsx`. */
  const [cuentaId, setCuentaId] = useState('')
  const refCuenta = useSelectResistenteAlReset(cuentaId)
  const [contado, setContado] = useState('')

  useAvisoDeExito(estado)

  /* Cerrar solo con éxito — ver el comentario en `registrar-gasto.tsx`. */
  const ultimoCerrado = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!estado.token || estado.token === ultimoCerrado.current) return

    ultimoCerrado.current = estado.token
    cerrar()
  }, [estado.token, cerrar])

  const caja = cajas.find((c) => c.id === cuentaId)
  const contadoCentavos = centavosContados(contado)

  /*
   * La diferencia en centavos, como la calcula `api/`: contado − libro. Es una
   * ayuda para quien cuenta, no la que vale: la que queda guardada la saca
   * `api/` del libro en el momento de registrar.
   */
  const diferencia =
    caja && contadoCentavos !== null ? contadoCentavos - aCentavos(caja.saldo) : null

  return (
    <form action={accion} className="grid gap-4">
      <p className="text-[13px] text-tenue">
        Cuente la plata que hay en la caja y anote el total. Si no coincide con el libro, la
        diferencia queda pendiente: el libro solo se ajusta cuando un administrador la aprueba.
      </p>

      <FormError id={idError}>{estado.error}</FormError>

      <label className="aq-etiqueta-campo">
        <span>Qué caja</span>
        <select
          ref={refCuenta}
          name="cuentaId"
          required
          value={cuentaId}
          onChange={(e) => setCuentaId(e.target.value)}
          className="aq-campo"
        >
          <option value="">Elija una caja…</option>
          {cajas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
        {caja ? (
          <span className="text-[12px] font-normal normal-case text-tenue">
            El libro dice {pesos(caja.saldo)}.
          </span>
        ) : null}
      </label>

      <div className="flex flex-wrap items-end gap-4">
        <label className="aq-etiqueta-campo w-40">
          <span>Cuánto contó</span>
          <input
            name="contado"
            required
            inputMode="decimal"
            placeholder="300000"
            value={contado}
            onChange={(e) => setContado(e.target.value)}
            className="aq-campo aq-cifra"
          />
        </label>

        <label className="aq-etiqueta-campo min-w-[11rem] flex-1">
          <span>Cuándo se contó</span>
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

      {diferencia === null ? null : diferencia === 0 ? (
        <p className="text-[13px] text-secundario">Cuadra con el libro.</p>
      ) : (
        <>
          {/*
            La diferencia dicha con su nombre —faltante o sobrante— y no con un
            signo: «−5.000» obliga a recordar qué se restó de qué.
          */}
          <div className="grid gap-1" aria-live="polite">
            <p className="aq-cifra text-[15px] font-medium text-principal">
              {diferencia < 0 ? 'Faltante de ' : 'Sobrante de '}
              {pesos(aMonto(Math.abs(diferencia)))}
            </p>
            <p className="text-[13px] text-secundario">
              El libro no cambia todavía: la diferencia espera la aprobación de un
              administrador.
            </p>
          </div>

          <label className="aq-etiqueta-campo">
            <span>Por qué no cuadra</span>
            <textarea
              name="motivo"
              required
              rows={3}
              placeholder="Se dio un vuelto de más en la venta de la tarde"
              className="aq-campo"
            />
            <span className="text-[12px] font-normal normal-case text-tenue">
              Es lo que el administrador lee para decidir si ajusta el libro.
            </span>
          </label>
        </>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={enviando} className="aq-boton aq-boton-primario">
          {enviando ? 'Registrando…' : 'Registrar el conteo'}
        </button>
        <button type="button" onClick={cerrar} className="aq-boton aq-boton-secundario">
          Cancelar
        </button>
      </div>
    </form>
  )
}
