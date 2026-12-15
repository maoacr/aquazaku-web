'use client'

import { ClipboardCheck } from 'lucide-react'
import { useActionState, useEffect, useId, useRef, useState } from 'react'
import {
  aprobarConteoDeCajaAction,
  type EstadoDeFormulario,
  rechazarConteoDeCajaAction,
} from '@/app/(app)/modulos/gastos/actions'
import { FormError } from '@/components/auth/form-error'
import { Modal } from '@/components/ui/modal'
import { Encabezados, Etiqueta, Tabla, Td, Th } from '@/components/ui/tabla'
import { Vacio } from '@/components/ui/vacio'
import type { ConteoDeCaja, EstadoDeConteoDeCaja } from '@/lib/api-types'
import { useAvisoDeExito } from '@/lib/formulario-cliente'
import { pesos } from '@/lib/plata'

const INICIAL: EstadoDeFormulario = {}

const ESTADO: Record<EstadoDeConteoDeCaja, { texto: string; tono: 'ok' | 'alerta' | 'neutro' }> = {
  cuadrado: { texto: 'Cuadró', tono: 'ok' },
  pendiente: { texto: 'Pendiente', tono: 'alerta' },
  aprobado: { texto: 'Aprobado', tono: 'neutro' },
  rechazado: { texto: 'Rechazado', tono: 'neutro' },
}

/**
 * Los conteos de caja de caja — M17, tramo 2 (S3, S5, D4).
 *
 * Una tabla y no tarjetas, por lo mismo que el libro: se recorre comparando
 * filas. Los pendientes se resaltan porque son lo único que pide algo: el
 * libro no se ajusta hasta que alguien los resuelve.
 *
 * Aprobar y rechazar solo aparecen con `conteosDeCaja:aprobar` (D3). El `pos` y el
 * `contador` ven la misma lista sin un solo botón. Ocultar es cosmética: la
 * barrera es el 403 de `api/` (RN-ACC-02).
 */
export function ConteosDeCaja({
  conteosDeCaja,
  puedeAprobar = false,
}: {
  conteosDeCaja: ConteoDeCaja[]
  puedeAprobar?: boolean
}) {
  if (conteosDeCaja.length === 0) {
    return (
      <Vacio variante="primera-vez" icono={ClipboardCheck} titulo="Todavía no hay conteos de caja">
        Acá van a aparecer los conteos de caja: cuánto se contó, cuánto decía el libro y si la
        diferencia ya se resolvió.
      </Vacio>
    )
  }

  return (
    <Tabla alto="max-h-[28rem]">
      <Encabezados>
        <Th fija>Cuándo</Th>
        <Th>Caja</Th>
        <Th>Contado</Th>
        <Th>Libro</Th>
        <Th>Diferencia</Th>
        <Th>Estado</Th>
        <Th>Quién contó</Th>
        <Th>Quién resolvió</Th>
        {puedeAprobar ? (
          <Th>
            <span className="sr-only">Acciones</span>
          </Th>
        ) : null}
      </Encabezados>

      <tbody>
        {conteosDeCaja.map((a) => (
          <Fila key={a.id} conteo={a} puedeAprobar={puedeAprobar} />
        ))}
      </tbody>
    </Tabla>
  )
}

/** La diferencia con su nombre: «Faltante $5.000», no «−5.000». */
function diferenciaLeida(diferencia: string): string {
  if (Number(diferencia) === 0) return 'Cuadra'

  return diferencia.startsWith('-')
    ? `Faltante ${pesos(diferencia.slice(1))}`
    : `Sobrante ${pesos(diferencia)}`
}

function Fila({ conteo: a, puedeAprobar }: { conteo: ConteoDeCaja; puedeAprobar: boolean }) {
  const pendiente = a.estado === 'pendiente'
  const estado = ESTADO[a.estado]

  return (
    <tr
      data-pendiente={pendiente ? 'si' : undefined}
      className={pendiente ? 'bg-error-fondo/40' : undefined}
    >
      <Td fija className="aq-cifra whitespace-nowrap">
        {a.ocurridoEl}
      </Td>

      <Td className="whitespace-nowrap text-principal">{a.cuenta}</Td>

      <Td className="aq-cifra whitespace-nowrap">{pesos(a.contado)}</Td>

      <Td className="aq-cifra whitespace-nowrap text-secundario">{pesos(a.saldoDelLibro)}</Td>

      <Td>
        <span className="aq-cifra whitespace-nowrap font-medium text-principal">
          {diferenciaLeida(a.diferencia)}
        </span>
        {/* El motivo va en la fila: es lo que el administrador lee para decidir. */}
        {a.motivo ? (
          <span className="block text-[12px] text-tenue">{a.motivo}</span>
        ) : null}
      </Td>

      <Td>
        <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>
      </Td>

      <Td className="text-secundario">{a.contadoPorNombre ?? '—'}</Td>

      <Td className="text-secundario">
        {a.resueltoPorNombre ?? '—'}
        {a.notaDeResolucion ? (
          <span className="block text-[12px] text-tenue">{a.notaDeResolucion}</span>
        ) : null}
      </Td>

      {puedeAprobar ? (
        <Td>
          {pendiente ? (
            <div className="flex flex-wrap gap-2">
              <Aprobar conteo={a} />
              <Rechazar conteo={a} />
            </div>
          ) : null}
        </Td>
      ) : null}
    </tr>
  )
}

/** Lo que el modal dice del conteo antes de confirmar. */
function Resumen({ conteo: a }: { conteo: ConteoDeCaja }) {
  return (
    <div className="grid gap-1">
      <p className="text-[15px] text-principal">
        {a.cuenta} — <span className="aq-cifra">{diferenciaLeida(a.diferencia)}</span>
      </p>
      <p className="text-[13px] text-secundario">
        Se contaron <span className="aq-cifra">{pesos(a.contado)}</span> y el libro decía{' '}
        <span className="aq-cifra">{pesos(a.saldoDelLibro)}</span>.
        {a.motivo ? ` Motivo: ${a.motivo}` : ''}
      </p>
    </div>
  )
}

/** Cierra el modal cuando la acción salió bien, una vez por éxito. */
function useCerrarAlTerminar(estado: EstadoDeFormulario, cerrar: () => void) {
  const ultimoCerrado = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!estado.token || estado.token === ultimoCerrado.current) return

    ultimoCerrado.current = estado.token
    cerrar()
  }, [estado.token, cerrar])
}

/**
 * Aprobar — escribe el ajuste en el libro.
 *
 * Un modal y no un clic directo: mueve plata y no se deshace. El modal dice
 * cuánto y en qué sentido antes de confirmar.
 */
function Aprobar({ conteo: a }: { conteo: ConteoDeCaja }) {
  const [abierto, setAbierto] = useState(false)
  const [estado, accion, enviando] = useActionState(aprobarConteoDeCajaAction, INICIAL)
  const idError = useId()
  const falta = a.diferencia.startsWith('-')
  const monto = pesos(falta ? a.diferencia.slice(1) : a.diferencia)

  useAvisoDeExito(estado)
  useCerrarAlTerminar(estado, () => setAbierto(false))

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="aq-boton aq-boton-secundario aq-boton-compacto"
      >
        Aprobar
      </button>

      <Modal abierto={abierto} cerrar={() => setAbierto(false)} titulo="Aprobar el conteo">
        <form action={accion} className="grid gap-4">
          <input type="hidden" name="conteoId" value={a.id} />

          <Resumen conteo={a} />

          <p className="text-[13px] text-secundario">
            {falta
              ? `Aprobarlo saca ${monto} de ${a.cuenta} como faltante de conteo. Si la caja no tiene esa plata, el sistema lo va a rechazar.`
              : `Aprobarlo suma ${monto} a ${a.cuenta} como sobrante de conteo.`}
          </p>

          <FormError id={idError}>{estado.error}</FormError>

          <label className="aq-etiqueta-campo">
            <span>Nota (opcional)</span>
            <textarea name="nota" rows={2} className="aq-campo" />
          </label>

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={enviando} className="aq-boton aq-boton-primario">
              {enviando ? 'Aprobando…' : 'Aprobar y ajustar el libro'}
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

/** Rechazar — con nota obligatoria. El libro no se toca. */
function Rechazar({ conteo: a }: { conteo: ConteoDeCaja }) {
  const [abierto, setAbierto] = useState(false)
  const [estado, accion, enviando] = useActionState(rechazarConteoDeCajaAction, INICIAL)
  const idError = useId()

  useAvisoDeExito(estado)
  useCerrarAlTerminar(estado, () => setAbierto(false))

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="aq-boton aq-boton-secundario aq-boton-compacto"
      >
        Rechazar
      </button>

      <Modal abierto={abierto} cerrar={() => setAbierto(false)} titulo="Rechazar el conteo">
        <form action={accion} className="grid gap-4">
          <input type="hidden" name="conteoId" value={a.id} />

          <Resumen conteo={a} />

          <p className="text-[13px] text-secundario">
            Rechazarlo deja el libro como estaba. La caja se puede volver a contar la caja.
          </p>

          <FormError id={idError}>{estado.error}</FormError>

          <label className="aq-etiqueta-campo">
            <span>Por qué se rechaza</span>
            <textarea
              name="nota"
              required
              rows={3}
              placeholder="Se contó mal: había un sobre en la caja fuerte"
              className="aq-campo"
            />
            <span className="text-[12px] font-normal normal-case text-tenue">
              Queda en el conteo, para quien lo contó.
            </span>
          </label>

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={enviando} className="aq-boton aq-boton-primario">
              {enviando ? 'Rechazando…' : 'Rechazar el conteo'}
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
