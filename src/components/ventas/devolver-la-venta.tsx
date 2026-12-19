'use client'

import { Undo2 } from 'lucide-react'
import { useActionState, useId, useState, useTransition } from 'react'
import {
  registrarDevolucionAction,
  ventaParaDevolverAction,
} from '@/app/(app)/modulos/ventas/actions'
import { FormError } from '@/components/auth/form-error'
import { Modal } from '@/components/ui/modal'
import type {
  CuentaConSaldo,
  EstadoDevuelto,
  Producto,
  VentaConDetalle,
  VentaDelListado,
} from '@/lib/api-types'
import type { EstadoDeFormulario } from '@/lib/formulario'
import {
  useAvisoDeExito,
  useCierreAlRegistrar,
  useSelectResistenteAlReset,
} from '@/lib/formulario-cliente'
import { LARGO_MINIMO_MOTIVO } from '@/lib/motivos'

const INICIAL: EstadoDeFormulario = {}

/** Una línea de la que todavía puede volver producto. */
interface LineaDevolvible {
  lineaId: string
  productoNombre: string
  vendidas: number
  disponibles: number
}

/**
 * Devolver parte de una venta — RN-VEN-10 y RN-GAS-22.
 *
 * ── Por qué es un tercer botón y no una variante de anular ──────────────────
 *
 * Quien mira una venta que hay que arreglar se hace una de tres preguntas:
 * «esto no debió existir» (anular), «quedó mal escrito» (corregir) o «el
 * cliente trajo parte de vuelta» (esto). La tercera no es un caso de las otras
 * dos: la venta ocurrió y sigue valiendo, y lo que cambia es que volvió
 * producto — puede volver más de una vez, y cada vez por una cantidad.
 *
 * ── El formulario vive acá y no en `acciones-de-venta.tsx` ──────────────────
 *
 * Porque necesita la venta que la lista no trae. La fila agrupa las líneas por
 * producto para poder leerse de un vistazo y al agrupar pierde el `id` de cada
 * una, que es justo a lo que la devolución apunta. Así que esto abre, pide la
 * venta y recién ahí sabe qué ofrecer: es un componente con su propio ciclo, no
 * un bloque de markup.
 */
export function DevolverLaVenta({
  venta,
  productos,
  cuentas = [],
}: {
  venta: VentaDelListado
  /** El catálogo: las líneas crudas traen `productoId` y no el nombre. */
  productos: Producto[]
  /**
   * De qué cuenta puede salir la plata — RN-GAS-22. Llega vacía cuando el rol
   * no ve las cuentas, y entonces una venta cobrada en el acto no se puede
   * devolver desde acá.
   */
  cuentas?: CuentaConSaldo[]
}) {
  const [abierto, setAbierto] = useState(false)
  const [detalle, setDetalle] = useState<VentaConDetalle | null>(null)
  const [cargando, empezarACargar] = useTransition()

  /*
   * La venta se pide CADA vez que se abre, como en `corregir-la-venta.tsx` —y
   * por la misma razón, agravada: entre una apertura y la otra pudo registrarse
   * otra devolución de esta misma venta, acá o desde otro mostrador. Con el
   * detalle cacheado, el tope de «lo que queda» sería el de hace un rato y el
   * formulario ofrecería devolver producto que ya volvió.
   *
   * Cargar es un EVENTO —alguien decidió devolver—, así que vive en el handler
   * y no en un `useEffect`.
   */
  const abrir = () => {
    setAbierto(true)
    setDetalle(null)

    empezarACargar(async () => {
      setDetalle(await ventaParaDevolverAction(venta.id))
    })
  }

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className="aq-boton aq-boton-secundario aq-boton-compacto"
      >
        <Undo2 aria-hidden className="size-4" />
        Realizar devolución
      </button>

      <Modal abierto={abierto} cerrar={() => setAbierto(false)} titulo="Realizar devolución">
        {cargando || detalle === null ? (
          <p className="py-6 text-center text-[13px] text-tenue">Buscando la venta…</p>
        ) : (
          <FormularioDeDevolucion
            detalle={detalle}
            productos={productos}
            cuentas={cuentas}
            alDevolver={() => setAbierto(false)}
          />
        )}
      </Modal>
    </>
  )
}

/**
 * Cuánto queda por devolver de cada línea.
 *
 * Es la misma cuenta que hace `api/` antes de aceptar —lo vendido menos lo ya
 * devuelto— y está acá para poder poner el tope ANTES de viajar. Quien decide
 * sigue siendo el servidor, que responde `DEVUELVE_DE_MAS` con el número real;
 * esto evita un rechazo que no se puede explicar en el mostrador.
 *
 * Las líneas sin nada disponible no entran: ofrecerlas sería ofrecer un error.
 */
function loDevolvible(detalle: VentaConDetalle, productos: Producto[]): LineaDevolvible[] {
  return detalle.lineas
    .map((linea) => {
      const devueltas = detalle.devoluciones
        .filter((devolucion) => devolucion.lineaId === linea.id)
        .reduce((suma, devolucion) => suma + devolucion.cantidad, 0)

      return {
        lineaId: linea.id,
        productoNombre:
          productos.find((producto) => producto.id === linea.productoId)?.nombre ?? 'el producto',
        vendidas: linea.cantidad,
        disponibles: linea.cantidad - devueltas,
      }
    })
    .filter((linea) => linea.disponibles > 0)
}

function FormularioDeDevolucion({
  detalle,
  productos,
  cuentas,
  alDevolver,
}: {
  detalle: VentaConDetalle
  productos: Producto[]
  cuentas: CuentaConSaldo[]
  alDevolver: () => void
}) {
  const devolvibles = loDevolvible(detalle, productos)

  /*
   * Con una sola línea devolvible no hay nada que elegir, y es el caso normal:
   * casi toda venta de mostrador tiene una. Dejar el desplegable en «Elija…»
   * obligaría a confirmar lo único que hay.
   */
  const [lineaId, setLineaId] = useState(devolvibles.length === 1 ? devolvibles[0]!.lineaId : '')
  const [cantidad, setCantidad] = useState(1)
  const [estadoProducto, setEstadoProducto] = useState<EstadoDevuelto>('sano')
  const [motivo, setMotivo] = useState('')
  const [cuentaId, setCuentaId] = useState('')

  const [estado, accion, enviando] = useActionState(registrarDevolucionAction, INICIAL)
  const idError = useId()

  const refLinea = useSelectResistenteAlReset(lineaId)
  const refEstado = useSelectResistenteAlReset(estadoProducto)
  const refCuenta = useSelectResistenteAlReset(cuentaId)

  useAvisoDeExito(estado)

  /*
   * Cerrar va por `useCierreAlRegistrar` y NO por `useLimpiezaAlRegistrar`:
   * `alDevolver` es un `setState` de `DevolverLaVenta`, el padre, y ese hook
   * corre durante el render. React lo rechaza con «Cannot update a component
   * while rendering a different component» — visto en el navegador, porque en
   * jsdom el aviso sale por consola y el render igual termina.
   */
  useCierreAlRegistrar(estado.token, alDevolver)

  /*
   * La plata vuelve solo si la venta la hizo entrar — RN-GAS-22. A crédito no
   * entró nada: lo que corresponde es bajarle la deuda, y eso lo hace `api/`
   * solo. Por eso el campo de la cuenta ni se dibuja: mandarlo devolvería
   * `CUENTA_SIN_PAGO`, un rechazo que quien atiende no eligió.
   */
  const laVentaCobro = detalle.medioDePago !== 'credito'

  /*
   * Las cuentas NO se filtran por saldo, aunque de acá salga plata: `api/`
   * rechaza con `SALDO_INSUFICIENTE` (RN-GAS-03) y ese mensaje lleva cuánto hay.
   * Esconder la cuenta sin saldo haría buscar en otro lado una cuenta que sí
   * aparece en el libro.
   */
  const cuentasActivas = cuentas.filter((cuenta) => cuenta.activa)

  if (devolvibles.length === 0) {
    return (
      <p className="py-4 text-[13px] text-secundario">
        De esta venta ya volvió todo lo que se había llevado. No queda nada por devolver.
      </p>
    )
  }

  if (laVentaCobro && cuentasActivas.length === 0) {
    return (
      <p className="py-4 text-[13px] text-alerta-texto">
        Esta venta se cobró en el acto, así que devolverla saca plata de una cuenta — y usted no ve
        ninguna cuenta activa. Pídale a un administrador que registre la devolución, o que le
        habilite la cuenta de la que sale.
      </p>
    )
  }

  const elegida = devolvibles.find((linea) => linea.lineaId === lineaId)
  const tope = elegida?.disponibles ?? 1

  /*
   * Cambiar de línea RECORTA la cantidad. Sin esto, quien eligió 5 de una línea
   * y después cambió a otra de la que queda 1 manda 5: `api/` lo rechaza con
   * `DEVUELVE_DE_MAS`, y el número del error habla de una línea que ya no es la
   * que se está mirando.
   */
  const elegirLinea = (nuevo: string) => {
    setLineaId(nuevo)

    const limite = devolvibles.find((linea) => linea.lineaId === nuevo)?.disponibles ?? 1
    setCantidad((actual) => Math.min(actual, limite))
  }

  /*
   * Por qué el botón está apagado, dicho en palabras. Un botón gris sin
   * explicación hace tocarlo tres veces y buscar el campo que falta a ojo.
   */
  const queFalta = !lineaId
    ? 'Falta elegir qué volvió.'
    : cantidad < 1 || cantidad > tope
      ? `Falta decir cuántas volvieron: entre 1 y ${tope}.`
      : motivo.trim().length < LARGO_MINIMO_MOTIVO
        ? `Faltan ${LARGO_MINIMO_MOTIVO - motivo.trim().length} caracteres de explicación.`
        : laVentaCobro && !cuentaId
          ? 'Falta decir de qué cuenta sale la plata.'
          : null

  return (
    <form action={accion} className="grid gap-4">
      <p className="text-[13px] text-tenue">
        La venta no se cancela: ocurrió, y volvió parte de lo que se llevó. Lo sano vuelve al lote y
        se puede vender; lo dañado y lo vencido también vuelven, y salen como descarte.{' '}
        {laVentaCobro
          ? 'La plata que se le devuelve al cliente sale de la cuenta que elija.'
          : 'Esta venta fue a crédito: no sale plata porque nunca entró, y lo que pasa es que baja la deuda del cliente por lo que valía lo devuelto.'}
      </p>

      <FormError id={idError}>{estado.error}</FormError>

      <label className="aq-etiqueta-campo">
        <span>Qué volvió</span>
        <select
          ref={refLinea}
          name="lineaId"
          value={lineaId}
          onChange={(e) => elegirLinea(e.target.value)}
          aria-describedby={idError}
          className="aq-campo"
        >
          {devolvibles.length > 1 ? <option value="">Elija qué producto volvió…</option> : null}
          {devolvibles.map((linea) => (
            <option key={linea.lineaId} value={linea.lineaId}>
              {linea.productoNombre} — quedan {linea.disponibles} de {linea.vendidas}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="aq-etiqueta-campo">
          <span>Cuántas volvieron</span>
          <input
            type="number"
            name="cantidad"
            value={cantidad}
            min={1}
            max={tope}
            step={1}
            onChange={(e) => setCantidad(Number(e.target.value))}
            className="aq-campo"
          />
        </label>

        <label className="aq-etiqueta-campo">
          <span>Cómo volvió</span>
          <select
            ref={refEstado}
            name="estadoProducto"
            value={estadoProducto}
            onChange={(e) => setEstadoProducto(e.target.value as EstadoDevuelto)}
            className="aq-campo"
          >
            <option value="sano">Sano — vuelve al lote y se puede vender</option>
            <option value="danado">Dañado — vuelve y sale como descarte</option>
            <option value="vencido">Vencido — vuelve y sale como descarte</option>
          </select>
        </label>
      </div>

      {laVentaCobro ? (
        <label className="aq-etiqueta-campo">
          <span>De qué cuenta sale la plata</span>
          <select
            ref={refCuenta}
            name="cuentaId"
            value={cuentaId}
            onChange={(e) => setCuentaId(e.target.value)}
            className="aq-campo"
          >
            <option value="">Elija una cuenta…</option>
            {cuentasActivas.map((cuenta) => (
              <option key={cuenta.id} value={cuenta.id}>
                {cuenta.nombre}
              </option>
            ))}
          </select>
          <span className="mt-1 text-[13px] font-normal normal-case text-tenue">
            Casi siempre la caja menor, que es de donde se paga en el mostrador.
          </span>
        </label>
      ) : null}

      <label className="aq-etiqueta-campo">
        <span>Por qué se devuelve</span>
        <textarea
          name="motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          rows={2}
          placeholder="El cliente trajo dos pacas sin abrir"
          className="aq-campo"
        />
        <span className="mt-1 text-[13px] font-normal normal-case text-tenue">
          Es lo que después dice si el producto salió mal de la planta o se manejó mal afuera.
        </span>
      </label>

      {queFalta ? <p className="text-[13px] text-tenue">{queFalta}</p> : null}

      <button
        type="submit"
        disabled={enviando || queFalta !== null}
        className="aq-boton aq-boton-primario justify-self-start"
      >
        {enviando ? 'Registrando…' : 'Registrar la devolución'}
      </button>
    </form>
  )
}
