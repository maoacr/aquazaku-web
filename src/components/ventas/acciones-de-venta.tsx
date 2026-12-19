'use client'

import { Pencil, Ban } from 'lucide-react'
import { useActionState, useId, useState } from 'react'
import { anularVentaAction } from '@/app/(app)/modulos/ventas/actions'
import { FormError } from '@/components/auth/form-error'
import { Modal } from '@/components/ui/modal'
import type { CuentaConSaldo, Producto, ResumenDeStock, VentaDelListado } from '@/lib/api-types'
import type { EstadoDeFormulario } from '@/lib/formulario'
import { useAvisoDeExito, useLimpiezaAlRegistrar } from '@/lib/formulario-cliente'
import { DevolverLaVenta } from './devolver-la-venta'
import { Mostrador, correccionDesde } from './mostrador'

const INICIAL: EstadoDeFormulario = {}

/**
 * Corregir, devolver o anular una venta — RN-VEN-16, RN-VEN-10 y RN-VEN-08.
 *
 * ── Las tres juntas, porque la pregunta es una sola ─────────────────────────
 *
 * Quien mira una venta que hay que arreglar se hace una pregunta con tres
 * respuestas: «quedó mal escrito» (corregir), «el cliente trajo parte de
 * vuelta» (devolver) o «esto no debió existir» (anular). Son las tres únicas
 * salidas que la venta tiene, y ponerlas en tres lugares distintos de la
 * pantalla obligaría a saber la respuesta antes de encontrar el botón.
 *
 * Devolver no es un caso de las otras dos: la venta ocurrió y sigue valiendo, y
 * lo que cambia es que volvió producto — puede volver más de una vez, y cada
 * vez por una cantidad.
 *
 * ── Por qué las tres van en secundario ──────────────────────────────────────
 *
 * Corregir es lo que se necesita casi siempre —un tipeo, el cliente equivocado—
 * y anular es lo excepcional. Pero ninguna de las tres es una acción de todos
 * los días sobre esta lista, así que las tres van en peso secundario: un botón
 * primario acá competiría con «Cobrar», que sí es lo que la pantalla viene a
 * hacer.
 *
 * ── Dónde vive cada formulario ──────────────────────────────────────────────
 *
 * El de la anulación está acá abajo: son dos campos. El de la corrección es el
 * mostrador entero, precargado. El de la devolución vive en
 * `devolver-la-venta.tsx` porque necesita lo que la fila de la lista NO trae:
 * el `id` de cada línea y cuánto ya volvió de cada una.
 */
export function AccionesDeVenta({
  venta,
  productos,
  stock,
  cuentas = [],
}: {
  venta: VentaDelListado
  productos: Producto[]
  stock: ResumenDeStock[]
  /**
   * A qué cuenta puede entrar la plata — RN-GAS-21. Solo se usa con
   * transferencia; llega vacía cuando el rol no ve las cuentas.
   */
  cuentas?: CuentaConSaldo[]
}) {
  const [corrigiendo, setCorrigiendo] = useState(false)
  const [anulando, setAnulando] = useState(false)

  /*
   * Una venta que ya no está confirmada no se toca más: ni se corrige, ni se
   * devuelve, ni se anula. `api/` lo rechaza igual —y el trigger de la base
   * también— pero mostrar botones que siempre fallan enseña a ignorar los
   * errores.
   */
  if (venta.estado !== 'confirmada') return null

  return (
    <div className="flex flex-wrap gap-2">
      {/*
        Un recargo por daño no tiene líneas —hay un trigger en la base que lo
        impide—, así que no hay nada que rehacer ni nada que pueda volver.
        Anular sí: el recargo se puede dejar sin efecto.
      */}
      {venta.tipo === 'producto' ? (
        <>
          <button
            type="button"
            onClick={() => setCorrigiendo(true)}
            className="aq-boton aq-boton-secundario aq-boton-compacto"
          >
            <Pencil aria-hidden className="size-4" />
            Corregir
          </button>

          <DevolverLaVenta venta={venta} productos={productos} cuentas={cuentas} />
        </>
      ) : null}

      <button
        type="button"
        onClick={() => setAnulando(true)}
        className="aq-boton aq-boton-secundario aq-boton-compacto"
      >
        <Ban aria-hidden className="size-4" />
        Anular
      </button>

      <Modal
        abierto={corrigiendo}
        cerrar={() => setCorrigiendo(false)}
        titulo="Corregir la venta"
      >
        {/*
          El MISMO mostrador, precargado. No es ahorro de código: es que quien
          corrige necesita exactamente las mismas decisiones que quien cobró —el
          piso, el precio a mano, el aviso de stock— y un formulario paralelo se
          separaría del real en el primer cambio.
        */}
        <Mostrador
          cuentas={cuentas}
          productos={productos}
          stock={stock}
          correccion={correccionDesde(venta)}
          alCorregir={() => setCorrigiendo(false)}
        />
      </Modal>

      <Modal abierto={anulando} cerrar={() => setAnulando(false)} titulo="Anular la venta">
        <FormularioDeAnulacion venta={venta} alAnular={() => setAnulando(false)} />
      </Modal>
    </div>
  )
}

/**
 * Anular — RN-VEN-03 y RN-VEN-08.
 *
 * El motivo NO es opcional, y aplica igual al admin: una anulación sin
 * explicación es un agujero en la caja que dentro de tres meses nadie puede
 * cerrar. El largo mínimo lo decide `api/`; acá se exige el mismo para poder
 * decir qué falta antes del viaje.
 */
function FormularioDeAnulacion({
  venta,
  alAnular,
}: {
  venta: VentaDelListado
  alAnular: () => void
}) {
  const [estado, accion, enviando] = useActionState(anularVentaAction, INICIAL)
  const [motivo, setMotivo] = useState('')
  const idError = useId()

  useAvisoDeExito(estado)

  /*
   * Cerrar va acá y no en un `if` suelto del render: `alAnular` pone estado en
   * el componente padre, y hacerlo durante el render de este dispara el aviso
   * de React sobre actualizar otro componente mientras se renderiza —y a veces
   * un bucle—. Este hook ya resuelve el «pasó una vez y solo una».
   */
  useLimpiezaAlRegistrar(estado.token, alAnular)

  return (
    <form action={accion} className="grid gap-4">
      <input type="hidden" name="ventaId" value={venta.id} />

      <p className="text-[13px] text-tenue">
        La venta no desaparece: cambia de estado y muestra por qué. El producto vuelve a su lote.
        Si la venta despachó botellones o prestó una base, también vuelven al stock
        {venta.medioDePago === 'credito' ? ' y la deuda del cliente baja sola' : ''}.
      </p>

      <FormError id={idError}>{estado.error}</FormError>

      <label className="aq-etiqueta-campo">
        <span>Por qué se anula</span>
        <textarea
          name="motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          rows={2}
          placeholder="El cliente devolvió el botellón sin abrir"
          aria-describedby={idError}
          className="aq-campo"
        />
        <span className="mt-1 text-[13px] font-normal normal-case text-tenue">
          Queda en la venta y en la bitácora, con su nombre y la hora.
        </span>
      </label>

      <button
        type="submit"
        disabled={enviando || motivo.trim().length < 10}
        className="aq-boton aq-boton-primario justify-self-start"
      >
        {enviando ? 'Anulando…' : 'Anular la venta'}
      </button>
    </form>
  )
}
