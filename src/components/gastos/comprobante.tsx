'use client'

import { Paperclip } from 'lucide-react'
import {
  type FormEvent,
  type ReactNode,
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import {
  adjuntarComprobanteAction,
  type EstadoDeFormulario,
} from '@/app/(app)/modulos/gastos/actions'
import { FormError } from '@/components/auth/form-error'
import { Modal } from '@/components/ui/modal'
import type { MovimientoDeDinero } from '@/lib/api-types'
import { useAvisoDeExito } from '@/lib/formulario-cliente'
import { pesos } from '@/lib/plata'
import { problemaDelComprobante, TIPOS_DE_COMPROBANTE } from './comprobante-reglas'

const INICIAL: EstadoDeFormulario = {}

/**
 * Comprobantes de un gasto — M17, tramo 2 (S4, D5).
 *
 * Ver es un ENLACE al Route Handler BFF (`/modulos/gastos/comprobante/:id`),
 * no a `api/`: el browser no le habla a `api/` (ADR-0002). Adjuntar va por un
 * Server Action, que arma el base64 del lado del servidor.
 */

/**
 * Los datos del formulario, con el archivo elegido puesto a mano.
 *
 * `new FormData(form)` ya lo incluye en el navegador; ponerlo explícito no
 * cambia nada ahí y hace que el envío no dependa de cómo cada entorno arma el
 * `FormData` de un `<input type="file">` (jsdom, por ejemplo, lo manda vacío).
 */
export function datosDelFormulario(formulario: HTMLFormElement): FormData {
  const datos = new FormData(formulario)
  const campo = formulario.elements.namedItem('comprobante')
  const archivo = campo instanceof HTMLInputElement ? campo.files?.[0] : undefined

  if (archivo) datos.set('comprobante', archivo)

  return datos
}

/**
 * El campo del archivo, con el aviso de tamaño ANTES de subir.
 *
 * Subir 6 MB por un teléfono para que el servidor diga «muy grande» es hacer
 * esperar a alguien por un no. El chequeo de acá es cortesía; el que decide es
 * `api/`, que además mira la firma de los bytes. Un archivo rechazado se
 * descarta del campo para que no viaje igual.
 */
export function CampoDeComprobante({ opcional = false }: { opcional?: boolean }) {
  /*
   * Sin `required` aunque no sea opcional: el Server Action ya contesta «elija
   * el archivo», y así el mensaje es el mismo en todos los navegadores.
   */
  const [problema, setProblema] = useState<string | null>(null)

  return (
    <label className="aq-etiqueta-campo">
      <span>
        Comprobante{' '}
        {opcional ? <span className="font-normal normal-case">(opcional)</span> : null}
      </span>
      <input
        type="file"
        name="comprobante"
        accept={TIPOS_DE_COMPROBANTE.join(',')}
        onChange={(e) => {
          const archivo = e.target.files?.[0]
          const encontrado = archivo ? problemaDelComprobante(archivo) : null

          setProblema(encontrado)
          if (encontrado) e.target.value = ''
        }}
        className="aq-campo"
      />
      {problema ? (
        <span role="alert" className="text-[12px] font-normal normal-case text-error-texto">
          {problema}
        </span>
      ) : (
        <span className="text-[12px] font-normal normal-case text-tenue">
          PDF o foto (JPG, PNG, WebP), hasta 5 MB.
        </span>
      )}
    </label>
  )
}

/** Subir el comprobante de un movimiento que ya está en el libro. */
export function FormularioDeComprobante({
  movimientoId,
  alAdjuntar,
  children,
}: {
  movimientoId: string
  alAdjuntar: () => void
  /** Botones extra al lado de «Adjuntar» (cancelar, cerrar). */
  children?: ReactNode
}) {
  const [estado, accion, enviando] = useActionState(adjuntarComprobanteAction, INICIAL)
  const idError = useId()

  useAvisoDeExito(estado)

  /* Cerrar solo con éxito — ver el comentario en `registrar-gasto.tsx`. */
  const ultimo = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!estado.token || estado.token === ultimo.current) return

    ultimo.current = estado.token
    alAdjuntar()
  }, [estado.token, alAdjuntar])

  /* `onSubmit` y no `<form action>`: ver `enviar` en `registrar-gasto.tsx`. */
  function alEnviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const datos = datosDelFormulario(e.currentTarget)

    startTransition(() => accion(datos))
  }

  return (
    <form onSubmit={alEnviar} className="grid gap-4">
      <input type="hidden" name="movimientoId" value={movimientoId} />

      <FormError id={idError}>{estado.error}</FormError>

      <CampoDeComprobante />

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={enviando} className="aq-boton aq-boton-primario">
          {enviando ? 'Subiendo…' : 'Adjuntar comprobante'}
        </button>
        {children}
      </div>
    </form>
  )
}

/** El botón del libro, con su modal. Uno por movimiento: `api/` rechaza el segundo. */
export function AdjuntarComprobante({ movimiento: m }: { movimiento: MovimientoDeDinero }) {
  const [abierto, setAbierto] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="aq-boton aq-boton-secundario aq-boton-compacto"
      >
        <Paperclip aria-hidden className="size-4" />
        Adjuntar comprobante
      </button>

      <Modal abierto={abierto} cerrar={() => setAbierto(false)} titulo="Adjuntar comprobante">
        <div className="grid gap-4">
          <p className="text-[15px] text-principal">
            {m.concepto} — <span className="aq-cifra">{pesos(m.monto)}</span>
          </p>
          <p className="text-[13px] text-tenue">
            Un comprobante por movimiento, y no se reemplaza: revise que sea el archivo correcto.
          </p>
          <FormularioDeComprobante movimientoId={m.id} alAdjuntar={() => setAbierto(false)}>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="aq-boton aq-boton-secundario"
            >
              Cancelar
            </button>
          </FormularioDeComprobante>
        </div>
      </Modal>
    </>
  )
}

/**
 * Abre el comprobante en otra pestaña: un PDF o una foto se miran al lado del
 * libro, no en lugar de él.
 */
export function VerComprobante({ movimientoId }: { movimientoId: string }) {
  return (
    <a
      href={`/modulos/gastos/comprobante/${movimientoId}`}
      target="_blank"
      rel="noopener noreferrer"
      className="aq-boton aq-boton-secundario aq-boton-compacto"
    >
      Ver comprobante
    </a>
  )
}
