import { afterEach, describe, expect, it, vi } from 'vitest'
import { registrarDevolucionAction } from '@/app/(app)/modulos/ventas/actions'

vi.mock('@/lib/api-server', () => ({ apiServerFetch: vi.fn(), apiServerFetchRaw: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const { apiServerFetchRaw } = await import('@/lib/api-server')
const { revalidatePath } = await import('next/cache')

/**
 * La mutación de la devolución — RN-VEN-10 y RN-GAS-22.
 *
 * ── Qué se afirma acá ───────────────────────────────────────────────────────
 *
 * El cuerpo que viaja. `POST /devoluciones` mueve stock Y plata, y los dos
 * campos que pueden romperse en silencio son la cantidad —que viaja como
 * número, no como el string del `FormData`— y `cuentaId`, que tiene que
 * OMITIRSE cuando no hay, no viajar vacío: `api/` lo valida como uuid y
 * devolvería un 400 de forma en vez del 422 que explica qué falta.
 *
 * Y la cuenta de más es peor que la que falta: en una venta a crédito `api/`
 * responde `CUENTA_SIN_PAGO`, un rechazo que quien atiende no puede explicar
 * porque él no eligió ninguna cuenta — la mandó el formulario.
 */

function form(campos: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(campos)) fd.set(k, v)
  return fd
}

function respuesta(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const OK = { montoAcreditado: '0.00', volvioAlStock: true }

function responde(status: number, body: unknown = OK): void {
  vi.mocked(apiServerFetchRaw).mockImplementation(async () => respuesta(status, body))
}

/** La URL, el método y el cuerpo con el que se llamó a `api/`. */
function loQueViajo(): { url: string; metodo: string; cuerpo: Record<string, unknown> } {
  const [url, opciones] = vi.mocked(apiServerFetchRaw).mock.calls[0] as [string, RequestInit]

  return {
    url,
    metodo: String(opciones.method),
    cuerpo: JSON.parse(String(opciones.body)) as Record<string, unknown>,
  }
}

const CAMPOS = {
  lineaId: '11111111-1111-4111-8111-111111111111',
  cantidad: '2',
  estadoProducto: 'sano',
  motivo: 'El cliente trajo dos pacas sin abrir',
}

afterEach(() => vi.clearAllMocks())

describe('registrarDevolucionAction', () => {
  it('manda la línea, la cantidad como número y el estado del producto', async () => {
    responde(201)

    await registrarDevolucionAction({}, form(CAMPOS))

    const { url, metodo, cuerpo } = loQueViajo()
    expect(url).toBe('/devoluciones')
    expect(metodo).toBe('POST')
    expect(cuerpo).toEqual({
      lineaId: CAMPOS.lineaId,
      cantidad: 2,
      estadoProducto: 'sano',
      motivo: 'El cliente trajo dos pacas sin abrir',
    })
  })

  it('manda la cuenta de la que sale la plata cuando se eligió una', async () => {
    responde(201)

    await registrarDevolucionAction(
      {},
      form({ ...CAMPOS, cuentaId: '22222222-2222-4222-8222-222222222222' }),
    )

    expect(loQueViajo().cuerpo).toMatchObject({
      cuentaId: '22222222-2222-4222-8222-222222222222',
    })
  })

  it('OMITE la cuenta cuando el campo viene vacío: una venta a crédito no la lleva', async () => {
    responde(201)

    await registrarDevolucionAction({}, form({ ...CAMPOS, cuentaId: '' }))

    expect(loQueViajo().cuerpo).not.toHaveProperty('cuentaId')
  })

  it('recorta el motivo antes de mandarlo', async () => {
    responde(201)

    await registrarDevolucionAction({}, form({ ...CAMPOS, motivo: '  Vino vencido de fábrica  ' }))

    expect(loQueViajo().cuerpo).toMatchObject({ motivo: 'Vino vencido de fábrica' })
  })

  it('dice que el producto volvió al lote cuando volvió sano', async () => {
    responde(201, { montoAcreditado: '0.00', volvioAlStock: true })

    const estado = await registrarDevolucionAction({}, form(CAMPOS))

    expect(estado.error).toBeUndefined()
    expect(estado.ok).toMatch(/volvió a su lote/i)
  })

  it('dice que salió como descarte cuando no volvió sano', async () => {
    responde(201, { montoAcreditado: '0.00', volvioAlStock: false })

    const estado = await registrarDevolucionAction({}, form({ ...CAMPOS, estadoProducto: 'danado' }))

    expect(estado.ok).toMatch(/descarte/i)
  })

  it('dice cuánto se le bajó de la deuda cuando la venta era a crédito', async () => {
    responde(201, { montoAcreditado: '20000.00', volvioAlStock: true })

    const estado = await registrarDevolucionAction({}, form(CAMPOS))

    /* El `$` de `Intl` va pegado con un espacio duro: se busca el número. */
    expect(estado.ok).toMatch(/20\.000/)
    expect(estado.ok).toMatch(/deuda/i)
  })

  it('vuelve a pedir las pantallas que la devolución cambió', async () => {
    responde(201)

    await registrarDevolucionAction({}, form(CAMPOS))

    const pedidas = vi.mocked(revalidatePath).mock.calls.map(([ruta]) => ruta)

    /* El producto volvió al lote, la plata salió de una cuenta, lo facturado
     * bajó y la deuda del cliente también. Las cinco pantallas muestran alguno
     * de esos cuatro números. */
    expect(pedidas).toEqual(
      expect.arrayContaining([
        '/modulos/ventas',
        '/modulos/stock',
        '/modulos/gastos',
        '/modulos/reportes',
        '/modulos/clientes',
        '/',
      ]),
    )
  })

  it('muestra el 422 de `api/` tal cual: lleva el número de lo que queda', async () => {
    responde(422, {
      code: 'DEVUELVE_DE_MAS',
      mensaje: 'esa línea vendió 5 y ya se devolvieron 4: queda 1',
    })

    const estado = await registrarDevolucionAction({}, form({ ...CAMPOS, cantidad: '3' }))

    expect(estado.error).toBe('esa línea vendió 5 y ya se devolvieron 4: queda 1')
  })

  it('con un 500 no inventa una explicación', async () => {
    responde(500, {})

    const estado = await registrarDevolucionAction({}, form(CAMPOS))

    expect(estado.error).toBe('No pudimos registrar la devolución.')
  })
})
