import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  corregirVentaAction,
  registrarCobroAction,
  registrarVentaAction,
} from '@/app/(app)/modulos/ventas/actions'

vi.mock('@/lib/api-server', () => ({ apiServerFetchRaw: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const { apiServerFetchRaw } = await import('@/lib/api-server')

/**
 * A qué cuenta entró la plata — RN-GAS-21.
 *
 * ── Por qué este archivo existe ─────────────────────────────────────────────
 *
 * Desde la migración 0036, una venta o un cobro cobrados en el acto escriben un
 * ingreso en el libro de dinero. Con efectivo la cuenta la decide `api/` —entra
 * a la caja menor activa y no se pregunta—, pero con transferencia hay que
 * decir a qué cuenta entró, y sin eso `api/` responde 422 `CUENTA_REQUERIDA`.
 *
 * Al revés también falla: mandar una cuenta con medio de pago efectivo da 422
 * `CUENTA_SIN_PAGO`. O sea que el campo no puede viajar «por las dudas»: viaja
 * exactamente cuando el medio es transferencia.
 *
 * Es la misma costura que ya se rompió con `precioManual` y con `direccionId`:
 * el mostrador puede dibujar el desplegable perfecto y `api/` puede aceptar el
 * campo perfecto, y entre los dos el action lo pierde sin que nada se ponga
 * rojo, porque las dos puntas siguen pasando sus propios tests.
 */

const VENTA_OK = { venta: { total: '11400.00' }, lineas: [], preciosManuales: [] }
const CORRECCION_OK = {
  venta: { id: 'v2', total: '11400.00' },
  reemplazada: { id: 'v1', total: '11400.00' },
  lineas: [],
  preciosManuales: [],
}
const COBRO_OK = { deudaRestante: '0.00', quedaSaldada: true }

const CUENTA = '3f1b0c7e-2a4d-4b8e-9c1f-5d6a7b8c9d0e'

const respuesta = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 201,
    headers: { 'content-type': 'application/json' },
  })

const formDeVenta = (extra: Record<string, string> = {}): FormData => {
  const fd = new FormData()
  fd.set('items', JSON.stringify([{ productoId: 'p-1', cantidad: 2 }]))
  fd.set('medioDePago', 'efectivo')
  for (const [clave, valor] of Object.entries(extra)) fd.set(clave, valor)
  return fd
}

const formDeCobro = (extra: Record<string, string> = {}): FormData => {
  const fd = new FormData()
  fd.set('clienteId', 'c-1')
  fd.set('monto', '50000')
  fd.set('medioDePago', 'efectivo')
  for (const [clave, valor] of Object.entries(extra)) fd.set(clave, valor)
  return fd
}

const cuerpoEnviado = (): Record<string, unknown> => {
  const llamada = vi.mocked(apiServerFetchRaw).mock.calls.at(-1)!
  const init = (llamada[1] ?? {}) as RequestInit
  return JSON.parse(String(init.body))
}

afterEach(() => vi.mocked(apiServerFetchRaw).mockReset())

describe('el alta de una venta', () => {
  it('manda la cuenta cuando se paga por transferencia', async () => {
    vi.mocked(apiServerFetchRaw).mockResolvedValue(respuesta(VENTA_OK))

    await registrarVentaAction(
      {},
      formDeVenta({ medioDePago: 'transferencia', cuentaId: CUENTA }),
    )

    expect(cuerpoEnviado().cuentaId).toBe(CUENTA)
  })

  /*
   * Esta es la punta que un `...(cuentaId && { cuentaId })` suelto deja pasar.
   * Con efectivo el campo tiene que estar AUSENTE, no vacío: `api/` responde
   * 422 `CUENTA_SIN_PAGO` ante una cuenta que no corresponde, y quien atiende
   * vería un rechazo que no puede explicar.
   */
  it('no manda la cuenta cuando se paga en efectivo, aunque el form la traiga', async () => {
    vi.mocked(apiServerFetchRaw).mockResolvedValue(respuesta(VENTA_OK))

    await registrarVentaAction({}, formDeVenta({ medioDePago: 'efectivo', cuentaId: CUENTA }))

    expect(cuerpoEnviado()).not.toHaveProperty('cuentaId')
  })

  /*
   * El crédito no escribe nada en el libro: la plata todavía no llegó. Si el
   * operador eligió transferencia, puso la cuenta y después cambió a crédito,
   * el valor viejo sigue en el form — y no puede viajar.
   */
  it('no manda la cuenta en una venta a crédito', async () => {
    vi.mocked(apiServerFetchRaw).mockResolvedValue(respuesta(VENTA_OK))

    await registrarVentaAction(
      {},
      formDeVenta({ medioDePago: 'credito', clienteId: 'c-1', cuentaId: CUENTA }),
    )

    expect(cuerpoEnviado()).not.toHaveProperty('cuentaId')
  })

  it('no manda la cuenta cuando es transferencia y el operador no la eligió', async () => {
    vi.mocked(apiServerFetchRaw).mockResolvedValue(respuesta(VENTA_OK))

    await registrarVentaAction({}, formDeVenta({ medioDePago: 'transferencia' }))

    expect(cuerpoEnviado()).not.toHaveProperty('cuentaId')
  })
})

/**
 * Corregir una venta reemplaza: `api/` baja el recaudo viejo y la venta nueva
 * escribe el suyo. Así que la corrección necesita la cuenta igual que el alta —
 * si se pierde acá, corregir una venta por transferencia la rechaza.
 */
describe('la corrección de una venta', () => {
  it('manda la cuenta cuando se paga por transferencia', async () => {
    vi.mocked(apiServerFetchRaw).mockResolvedValue(respuesta(CORRECCION_OK))

    await corregirVentaAction(
      {},
      formDeVenta({
        ventaId: 'v1',
        motivo: 'el cliente pagó por transferencia, no en efectivo',
        medioDePago: 'transferencia',
        cuentaId: CUENTA,
      }),
    )

    expect(cuerpoEnviado().cuentaId).toBe(CUENTA)
  })

  it('no manda la cuenta cuando se paga en efectivo', async () => {
    vi.mocked(apiServerFetchRaw).mockResolvedValue(respuesta(CORRECCION_OK))

    await corregirVentaAction(
      {},
      formDeVenta({
        ventaId: 'v1',
        motivo: 'se cargó una unidad de más en el pedido',
        medioDePago: 'efectivo',
        cuentaId: CUENTA,
      }),
    )

    expect(cuerpoEnviado()).not.toHaveProperty('cuentaId')
  })
})

/**
 * El abono de un crédito es el otro lado de la misma regla: ahí la plata SÍ
 * llega, y por eso `POST /cobros` escribe su propio ingreso en el libro.
 */
describe('el abono de un crédito', () => {
  it('manda la cuenta cuando se abona por transferencia', async () => {
    vi.mocked(apiServerFetchRaw).mockResolvedValue(respuesta(COBRO_OK))

    await registrarCobroAction(
      {},
      formDeCobro({ medioDePago: 'transferencia', cuentaId: CUENTA }),
    )

    expect(cuerpoEnviado().cuentaId).toBe(CUENTA)
  })

  it('no manda la cuenta cuando se abona en efectivo', async () => {
    vi.mocked(apiServerFetchRaw).mockResolvedValue(respuesta(COBRO_OK))

    await registrarCobroAction({}, formDeCobro({ medioDePago: 'efectivo', cuentaId: CUENTA }))

    expect(cuerpoEnviado()).not.toHaveProperty('cuentaId')
  })
})
