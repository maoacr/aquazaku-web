'use server'

import { revalidatePath } from 'next/cache'
import { hoyEnLaPlanta } from '@/lib/hora-de-la-planta'
import { apiServerFetch, apiServerFetchRaw } from '@/lib/api-server'
import type {
  ResultadoDeCorreccion,
  ResultadoDeDevolucion,
  ResultadoDeVenta,
  VentaConDetalle,
} from '@/lib/api-types'
import { pesos } from '@/lib/plata'
import { cuerpoDeError } from '@/lib/form-errors'
import { type EstadoDeFormulario, exito } from '@/lib/formulario'

/**
 * Mutaciones de ventas — M6.
 *
 * Ninguna decide permisos ni alcance: `api/` valida con `requirePermission` y
 * recorta con la matriz. Un `pos` que intente anular la venta de otro recibe un
 * 403 con su mensaje, y eso es lo que se muestra.
 */

const RUTA = '/modulos/ventas'

async function mensajeDeError(res: Response, generico: string): Promise<string> {
  const { code, mensaje } = await cuerpoDeError(res)

  // Los 422 de este módulo ya dicen qué hacer y llevan el número real —
  // cuántas unidades quedan, cuánto debe el cliente. Reescribirlos los
  // empeoraría.
  if (res.status === 422 && mensaje) return mensaje
  if (code === 'NO_ES_SU_VENTA' && mensaje) return mensaje
  if (res.status === 403) return 'No tiene permiso para hacer esto.'

  return generico
}

/**
 * A qué cuenta entró la plata — RN-GAS-21.
 *
 * Desde la migración 0036 una venta o un cobro cobrados en el acto escriben un
 * ingreso en el libro de dinero, y la cuenta hace falta solo con transferencia:
 * con efectivo la decide `api/` —entra a la caja menor activa y no se
 * pregunta— y con crédito no se escribe nada, porque la plata todavía no llegó.
 *
 * Por eso el campo no puede viajar «por las dudas»: una cuenta con medio de
 * pago efectivo da 422 `CUENTA_SIN_PAGO`, y su ausencia con transferencia da
 * 422 `CUENTA_REQUERIDA`. Las dos puntas son rechazos que quien atiende no
 * puede explicar, así que la condición vive acá, en el único lugar donde el
 * `FormData` se vuelve JSON, y no repetida en los tres cuerpos.
 *
 * Vacío con transferencia tampoco viaja: la pantalla ya apaga el botón y dice
 * qué falta, y mandar `cuentaId: ''` cambiaría ese aviso por un 400 de forma.
 */
function cuentaDelCobro(formData: FormData): { cuentaId?: string } {
  if (String(formData.get('medioDePago') ?? 'efectivo') !== 'transferencia') return {}

  const cuentaId = String(formData.get('cuentaId') ?? '').trim()
  return cuentaId ? { cuentaId } : {}
}

export interface EstadoDeVenta extends EstadoDeFormulario {
  /** El descuento se recortó contra el piso. No es un error. */
  avisoDePiso?: string
}

export async function registrarVentaAction(
  _previo: EstadoDeVenta,
  formData: FormData,
): Promise<EstadoDeVenta> {
  /*
   * Las líneas llegan como JSON en un campo oculto: un carrito es una lista de
   * longitud variable, y `FormData` no la representa sin inventar una
   * convención de nombres (`items[0][productoId]`) que después hay que parsear.
   */
  /*
   * Vacío o igual a hoy es lo mismo que no mandarla: la comparación se hace
   * acá y no en `api/` porque es quien sabe qué día es hoy PARA QUIEN MIRA la
   * pantalla, que es el mismo día de la planta.
   */
  const fecha = String(formData.get('ocurrioEn') ?? '').trim()
  const ocurrioEn = fecha && fecha !== hoyEnLaPlanta() ? fecha : undefined

  const parseados = itemsDelFormulario(formData)
  if ('error' in parseados) return parseados
  const { items } = parseados

  const clienteId = String(formData.get('clienteId') ?? '')

  /*
   * A dónde se entrega — RN-VEN-18.
   *
   * Solo viaja si hay cliente. Una dirección cuelga de un cliente
   * (RN-CLI-07): mandarla en una venta anónima sería un dato que no le
   * pertenece a nadie, y `api/` la rechaza con `DIRECCION_SIN_CLIENTE`.
   *
   * No se confunde con `baseDireccionId`. Esa dice dónde se reclama una base
   * prestada (RN-BAS-03) y solo existe cuando sale una base; esta dice a dónde
   * va la venta, y existe siempre que haya cliente.
   */
  const direccionId = String(formData.get('direccionId') ?? '').trim()

  const codigo = String(formData.get('codigoDescuento') ?? '').trim()

  /*
   * Botellones despachados y recibidos — RN-VEN-17.
   *
   * Viajan siempre (defaults del form son 1-a-1, ambos > 0 en una venta con
   * recargas). El servidor usa `>= 0` y rechaza negativos; el cap sobre
   * `entregados` (no exceder `botellonesEnCarrito`) lo aplica `api/` con
   * `BOTELLONES_SIN_RESPALDO`.
   */
  const entregados = Number(formData.get('botellonesEntregados') ?? 0)
  const recibidos = Number(formData.get('botellonesRecibidos') ?? 0)

  /*
   * La base viaja DENTRO de la venta — RN-BAS-03.
   *
   * Las dos cosas entran juntas o no entra ninguna: si el préstamo falla, la
   * venta tampoco se hace. Es lo correcto — quien atiende todavía no cobró.
   *
   * Solo viaja si vienen los dos datos: el sticker sin dirección no se puede
   * prestar (una base va a un lugar, no a una persona) y la dirección sin
   * sticker no dice qué base.
   */
  const baseSticker = String(formData.get('baseSticker') ?? '').trim()
  const baseDireccionId = String(formData.get('baseDireccionId') ?? '').trim()

  const res = await apiServerFetchRaw('/ventas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      medioDePago: String(formData.get('medioDePago') ?? 'efectivo'),
      ...cuentaDelCobro(formData),
      ...(clienteId && { clienteId, ...(direccionId && { direccionId }) }),
      items,
      ...(codigo && { codigoDescuento: codigo }),
      ...(entregados > 0 && { botellonesEntregados: entregados }),
      ...(recibidos > 0 && { botellonesRecibidos: recibidos }),
      ...(baseSticker &&
        baseDireccionId && { base: { sticker: baseSticker, direccionId: baseDireccionId } }),
      /*
       * La fecha del hecho, solo si no es hoy — RN-VEN-14.
       *
       * Ausente significa «ahora», y entonces `api/` deja que la base ponga la
       * hora real: es el caso del mostrador, donde la hora sirve. Mandarla
       * siempre convertiría toda venta de hoy en una venta anclada al mediodía.
       *
       * El `<input type="date">` entrega AAAA-MM-DD sin importar cómo lo muestre
       * —el navegador lo pinta DD/MM/AAAA con el locale es-CO—, así que no hay
       * conversión que hacer acá.
       */
      ...(ocurrioEn && { ocurrioEn }),
      requiereFacturaElectronica: formData.get('requiereFactura') === 'si',
    }),
  })

  if (!res.ok) return { error: await mensajeDeError(res, 'No pudimos registrar la venta.') }

  const resultado = (await res.json()) as ResultadoDeVenta

  revalidatePath(RUTA)
  revalidatePath('/modulos/stock')
  /*
   * Seguimientos lee la fecha de la ÚLTIMA venta de cada dirección, así que
   * cualquier cosa que toque una venta lo cambia. Sin esta línea la pantalla se
   * sirve de caché y sigue mandando a llamar a alguien que acaba de comprar.
   *
   * Es exactamente el caso que reportó la operación: se le asigna la dirección
   * a una venta vieja con el lápiz, las dos ventas quedan en la misma puerta —y
   * la lista debería mostrar UNA fila con los días de la más reciente— pero la
   * fila de 40 días seguía arriba de todo. La API ya devolvía bien; lo que no
   * se volvía a pedir era la página.
   */
  revalidatePath('/modulos/seguimientos')

  return {
    ...exito(
      `Venta registrada por $${Number(resultado.venta.total).toLocaleString('es-CO')}.` +
        // Que la base salió queda dicho en el mismo aviso: es lo que quien
        // atiende necesita confirmar antes de que el cliente se vaya.
        (resultado.basePrestada
          ? ` La base ${resultado.basePrestada.idSticker} quedó a su nombre.`
          : ''),
    ),
    /*
     * El recorte contra el piso NO es un error: la venta se hizo. Va aparte
     * para poder mostrarlo con otro peso — quien cobró tiene que saber que el
     * código no entró entero, sin que parezca que algo salió mal.
     */
    ...(resultado.descuentoAplicadoParcialmente && {
      avisoDePiso:
        'El código valía más de lo que el precio mínimo permite descontar. Se cobró el mínimo.',
    }),
  }
}

/**
 * Corregir una venta registrada — RN-VEN-16.
 *
 * ── Manda la venta ENTERA, no lo que cambió ─────────────────────────────────
 *
 * El cuerpo es el mismo que el de registrar, y a propósito: `api/` la vuelve a
 * registrar de cero, con las mismas validaciones de stock, piso, crédito y
 * vigencia. Mandar un parche obligaría a fusionar lo nuevo con lo viejo del
 * lado del servidor, y esa fusión es la edición que RN-VEN-02 prohíbe, escrita
 * en otro lugar.
 *
 * ── `ocurrioEn` sí viaja, y siempre — RN-VEN-16 fecha corregible ────────────
 *
 * La corrección PUEDE llevar override de fecha dentro del piso de 90 días de
 * RN-VEN-14. El modal pre-carga con la fecha original —queda en
 * `ocurrioEnOriginal`— y se envía SIEMPRE, incluso si el admin no la tocó:
 *
 * - si viene vacío (no es el caso normal, el modal siempre pinta el input),
 *   se omite para que `api/` herede el instante de la original;
 * - si viene con un día distinto al de la original, `api/` lo valida y lo
 *   persiste al mediodía de la planta;
 * - si viene IGUAL a la original (D10), también se manda: el admin vio el
 *   campo, confirmó la fecha, y la auditoría tiene que registrar esa
 *   intención — no la herencia silenciosa.
 *
 * El filtro "igual a hoy = undefined" del alta NO se aplica acá: ese filtro
 * existe porque el alta sin override usa `defaultNow()` y la corrección SIEMPRE
 * escribe un `createdAt` explícito vía `Reemplazo`. Lo explica `corregirVenta`
 * en `api/src/modules/ventas/correccion.ts`.
 *
 * ── Lo que sí viaja ahora: los dos campos de botellones — RN-VEN-17 ──────
 *
 * La corrección puede mover `botellonesEntregados` y `botellonesRecibidos`.
 * Viajan siempre (pre-cargados con los valores originales, editables). Si el
 * operador no los toca, el server los toma como delta=0 y no inserta
 * compensatorios. Si los mueve, el server inserta `tipo='ajuste'` con el delta.
 */
export async function corregirVentaAction(
  _previo: EstadoDeVenta,
  formData: FormData,
): Promise<EstadoDeVenta> {
  const ventaId = String(formData.get('ventaId') ?? '')
  const motivo = String(formData.get('motivo') ?? '').trim()

  /*
   * La fecha del modal — ver el comment del action arriba. Vacío ⇒ se omite
   * para que `api/` herede; cualquier valor no-vacío viaja explícito.
   */
  const fecha = String(formData.get('ocurrioEn') ?? '').trim()
  const ocurrioEn = fecha || undefined

  const items = itemsDelFormulario(formData)
  if ('error' in items) return items

  const clienteId = String(formData.get('clienteId') ?? '')

  /*
   * A dónde se entrega — RN-VEN-18.
   *
   * Solo viaja si hay cliente. Una dirección cuelga de un cliente
   * (RN-CLI-07): mandarla en una venta anónima sería un dato que no le
   * pertenece a nadie, y `api/` la rechaza con `DIRECCION_SIN_CLIENTE`.
   *
   * No se confunde con `baseDireccionId`. Esa dice dónde se reclama una base
   * prestada (RN-BAS-03) y solo existe cuando sale una base; esta dice a dónde
   * va la venta, y existe siempre que haya cliente.
   */
  const direccionId = String(formData.get('direccionId') ?? '').trim()

  const codigo = String(formData.get('codigoDescuento') ?? '').trim()

  const entregados = Number(formData.get('botellonesEntregados') ?? 0)
  const recibidos = Number(formData.get('botellonesRecibidos') ?? 0)

  const res = await apiServerFetchRaw(`/ventas/${ventaId}/correccion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      motivo,
      medioDePago: String(formData.get('medioDePago') ?? 'efectivo'),
      ...cuentaDelCobro(formData),
      ...(clienteId && { clienteId, ...(direccionId && { direccionId }) }),
      items: items.items,
      ...(codigo && { codigoDescuento: codigo }),
      ...(ocurrioEn && { ocurrioEn }),
      ...(entregados > 0 && { botellonesEntregados: entregados }),
      ...(recibidos > 0 && { botellonesRecibidos: recibidos }),
      requiereFacturaElectronica: formData.get('requiereFactura') === 'si',
    }),
  })

  if (!res.ok) return { error: await mensajeDeError(res, 'No pudimos corregir la venta.') }

  const resultado = (await res.json()) as ResultadoDeCorreccion

  revalidatePath(RUTA)
  revalidatePath('/modulos/stock')
  revalidatePath('/modulos/clientes', 'layout')
  revalidatePath('/modulos/seguimientos')

  const antes = Number(resultado.reemplazada.total)
  const despues = Number(resultado.venta.total)

  return exito(
    antes === despues
      ? 'Venta corregida. El total no cambió.'
      : `Venta corregida: de $${antes.toLocaleString('es-CO')} a $${despues.toLocaleString('es-CO')}.`,
  )
}

/**
 * Las líneas del carrito, validadas, o el error que dice qué falta.
 *
 * Lo comparten registrar y corregir porque es el MISMO carrito: la corrección
 * vuelve a registrar la venta entera, no parchea la vieja. Duplicar este
 * parseo dejaría que el mensaje sobre el precio a mano existiera en un camino y
 * no en el otro.
 */
function itemsDelFormulario(
  formData: FormData,
): { items: { productoId: string; cantidad: number; precioManual?: string }[] } | { error: string } {
  /*
   * Las líneas llegan como JSON en un campo oculto: un carrito es una lista de
   * longitud variable, y `FormData` no la representa sin inventar una
   * convención de nombres (`items[0][productoId]`) que después hay que parsear.
   */
  const crudos = JSON.parse(String(formData.get('items') ?? '[]')) as {
    productoId: string
    cantidad: number
    /** El precio escrito a mano, en pesos enteros — RN-VEN-15. */
    precioManual?: string
  }[]

  if (crudos.length === 0) {
    return { error: 'Agregue al menos un producto antes de cobrar.' }
  }

  /*
   * La clave se OMITE cuando nadie escribió un precio — RN-VEN-15.
   *
   * `api/` distingue ausente («cobrá la lista») de presente («cobrá esto»), y un
   * `''` que llegue por un checkbox tildado sin número volvería como un 400 de
   * Zod que habla de un regex. Acá todavía se puede decir qué falta.
   */
  if (crudos.some((i) => i.precioManual !== undefined && !i.precioManual.trim())) {
    return { error: 'Escriba el precio que cobró, o destilde la casilla para usar el de la lista.' }
  }

  return {
    items: crudos.map(({ productoId, cantidad, precioManual }) => ({
      productoId,
      cantidad,
      ...(precioManual?.trim() && { precioManual: precioManual.trim() }),
    })),
  }
}

export async function anularVentaAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const id = String(formData.get('ventaId') ?? '')

  const res = await apiServerFetchRaw(`/ventas/${id}/anulacion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ motivo: String(formData.get('motivo') ?? '').trim() }),
  })

  if (!res.ok) return { error: await mensajeDeError(res, 'No pudimos anular la venta.') }

  revalidatePath(RUTA)
  revalidatePath('/modulos/stock')
  /*
   * La ficha del cliente también muestra esta venta, y desde M17 se puede
   * anular DESDE ahí. Sin esto, la tarjeta se queda diciendo «Confirmada»
   * encima de una deuda que ya bajó, que es la clase de pantalla que hace que
   * alguien anule dos veces.
   */
  revalidatePath('/modulos/clientes', 'layout')
  /* Anular NO reinicia el reloj: la dirección vuelve a contar desde la venta anterior. */
  revalidatePath('/modulos/seguimientos')

  return exito('Venta anulada. El producto volvió a su lote.')
}

/**
 * La venta que se va a devolver, con sus líneas y lo ya devuelto.
 *
 * ── Por qué hace falta pedirla, teniendo la fila ────────────────────────────
 *
 * La lista agrupa las líneas por producto para poder decir «3 × botellón de 20
 * L» en una sola línea, y al agrupar pierde el `id` de cada fila. `POST
 * /devoluciones` apunta a UNA línea concreta, así que ese id no es un detalle
 * que se pueda derivar: hay que ir a buscarlo.
 *
 * Y con él vienen las devoluciones ya hechas, que es lo único que dice cuánto
 * queda por devolver. Sin eso el formulario ofrecería devolver las 5 pacas de
 * una línea de la que ya volvieron 4, y el tope lo pondría `api/` con un 422.
 *
 * Se pide al abrir el modal y no con la lista: treinta filas traerían treinta
 * ventas con su detalle para que alguien devuelva una.
 */
export async function ventaParaDevolverAction(ventaId: string): Promise<VentaConDetalle> {
  return apiServerFetch<VentaConDetalle>(`/ventas/${ventaId}`)
}

/**
 * Registrar una devolución — RN-VEN-10 y RN-GAS-22.
 *
 * ── Devolver no es anular ───────────────────────────────────────────────────
 *
 * La anulación cancela la venta entera; la devolución no cancela nada: la venta
 * ocurrió y después volvió PARTE del producto. Por eso apunta a una línea y
 * lleva una cantidad, y por eso se puede repetir sobre la misma venta.
 *
 * ── La cuenta se OMITE, no viaja vacía ──────────────────────────────────────
 *
 * `cuentaId` dice de dónde sale la plata que se le devuelve al cliente, y hace
 * falta solo si la venta cobró en el acto. A crédito no entró plata: lo que
 * corresponde es bajarle la deuda, y eso lo hace `api/` solo. Mandar `''` en
 * ese caso devolvería un 400 de forma —Zod lo valida como uuid— en vez del
 * mensaje que explica qué falta, y mandar una cuenta de verdad en una venta a
 * crédito devolvería `CUENTA_SIN_PAGO`: un rechazo que quien atiende no puede
 * explicar, porque él no eligió ninguna cuenta.
 *
 * La condición vive acá, en el único lugar donde el `FormData` se vuelve JSON,
 * igual que `cuentaDelCobro` del lado del ingreso.
 */
export async function registrarDevolucionAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const cuentaId = String(formData.get('cuentaId') ?? '').trim()

  const res = await apiServerFetchRaw('/devoluciones', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      lineaId: String(formData.get('lineaId') ?? ''),
      /* Número, no el string del `FormData`: el esquema lo valida como entero. */
      cantidad: Number(formData.get('cantidad') ?? 0),
      estadoProducto: String(formData.get('estadoProducto') ?? 'sano'),
      motivo: String(formData.get('motivo') ?? '').trim(),
      ...(cuentaId && { cuentaId }),
    }),
  })

  if (!res.ok) return { error: await mensajeDeError(res, 'No pudimos registrar la devolución.') }

  const { montoAcreditado, volvioAlStock } = (await res.json()) as ResultadoDeDevolucion

  revalidatePath(RUTA)
  /* El producto volvió al lote —sano o no: el descarte sale después, de ahí. */
  revalidatePath('/modulos/stock')
  /*
   * La plata que vuelve sale de una cuenta — RN-GAS-22. Sin esto, el saldo de
   * la caja menor se sigue mostrando como estaba antes del reembolso.
   */
  revalidatePath('/modulos/gastos')
  /* Lo devuelto resta de lo facturado — RN-CON-11. */
  revalidatePath('/modulos/reportes')
  /* A crédito, la deuda del cliente baja sola: la ficha la muestra. */
  revalidatePath('/modulos/clientes', 'layout')
  /* El tablero del home muestra lo vendido del día, ya neto de devoluciones. */
  revalidatePath('/')

  const deuda = Number(montoAcreditado)

  return exito(
    'Devolución registrada. ' +
      (volvioAlStock
        ? 'El producto volvió a su lote y se puede volver a vender.'
        : 'El producto volvió a su lote y salió como descarte.') +
      (deuda > 0 ? ` Se le bajaron ${pesos(montoAcreditado)} de la deuda.` : ''),
  )
}

export async function registrarCobroAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const clienteId = String(formData.get('clienteId') ?? '')

  const res = await apiServerFetchRaw('/cobros', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clienteId,
      monto: String(formData.get('monto') ?? '').trim(),
      medioDePago: String(formData.get('medioDePago') ?? 'efectivo'),
      ...cuentaDelCobro(formData),
      observaciones: String(formData.get('observaciones') ?? '').trim() || undefined,
    }),
  })

  if (!res.ok) return { error: await mensajeDeError(res, 'No pudimos registrar el cobro.') }

  const { deudaRestante, quedaSaldada } = (await res.json()) as {
    deudaRestante: string
    quedaSaldada: boolean
  }

  revalidatePath(`/modulos/clientes/${clienteId}`)

  return exito(
    quedaSaldada
      ? 'Cobro registrado. El cliente queda al día.'
      : `Cobro registrado. Quedan $${Number(deudaRestante).toLocaleString('es-CO')}.`,
  )
}

export type { EstadoDeFormulario }
