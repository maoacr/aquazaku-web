import { afterEach, describe, expect, it, vi } from 'vitest'
import { anularTrasladoAction, trasladarAction } from '@/app/(app)/modulos/gastos/actions'

vi.mock('@/lib/api-server', () => ({ apiServerFetch: vi.fn(), apiServerFetchRaw: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const { apiServerFetchRaw } = await import('@/lib/api-server')
const { revalidatePath } = await import('next/cache')

/**
 * Los traslados entre cuentas — M17, tramo 2 (S2, D2).
 *
 * Igual que en `gastos-actions.test.ts`, lo que puede romperse en silencio es
 * el cuerpo y la URL: un traslado mandado a la ruta de egresos sería un gasto
 * que no ocurrió, y anular una pata por la ruta de movimientos la rechaza
 * `api/` con un 409 que la pantalla no tendría por qué provocar.
 */

function form(campos: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(campos)) fd.set(k, v)
  return fd
}

function respondeSiempre(status: number, body: unknown = {}): void {
  vi.mocked(apiServerFetchRaw).mockImplementation(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  )
}

function loQueViajo(): { url: string; metodo: string; cuerpo: Record<string, unknown> } {
  const [url, opciones] = vi.mocked(apiServerFetchRaw).mock.calls[0] as [string, RequestInit]

  return {
    url,
    metodo: String(opciones.method),
    cuerpo: JSON.parse(String(opciones.body)) as Record<string, unknown>,
  }
}

const MAYOR = '11111111-1111-1111-1111-111111111111'
const MENOR = '22222222-2222-2222-2222-222222222222'

const UN_TRASLADO = {
  cuentaOrigenId: MAYOR,
  cuentaDestinoId: MENOR,
  monto: '300000',
  ocurridoEl: '2026-11-10',
  concepto: 'Base de la caja para la semana',
}

/** Lo que devuelve `api/`: el id y las dos patas. */
const CREADO = {
  trasladoId: 'tr-1',
  salida: { id: 'm-1', monto: '300000.00', tipo: 'traslado_salida' },
  entrada: { id: 'm-2', monto: '300000.00', tipo: 'traslado_entrada' },
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('trasladar', () => {
  it('manda exactamente los cinco campos a `/gastos/traslados`', async () => {
    respondeSiempre(201, CREADO)

    await trasladarAction({}, form(UN_TRASLADO))

    const viajo = loQueViajo()

    expect(viajo.url).toBe('/gastos/traslados')
    expect(viajo.metodo).toBe('POST')
    expect(viajo.cuerpo).toEqual(UN_TRASLADO)
  })

  it('el éxito dice el monto trasladado y revalida la pantalla', async () => {
    respondeSiempre(201, CREADO)

    const estado = await trasladarAction({}, form(UN_TRASLADO))

    expect(estado.ok).toContain('300.000')
    expect(estado.token).toBeTruthy()
    expect(estado.error).toBeUndefined()
    expect(revalidatePath).toHaveBeenCalledWith('/modulos/gastos')
  })

  /*
   * Los tres rechazos del servicio pasan con el mensaje de `api/`: es el que
   * dice qué corregir —cuánto hay, qué cuenta—. Ninguno revalida: nada se movió.
   */
  for (const [code, mensaje] of [
    ['SALDO_INSUFICIENTE', 'Caja mayor tiene 100000.00 y el traslado es de 300000.00'],
    ['TRASLADO_A_LA_MISMA_CUENTA', 'el origen y el destino son la misma cuenta'],
    ['CUENTA_INACTIVA', 'Banco cerrado está inactiva'],
  ] as const) {
    it(`${code}: muestra el mensaje de \`api/\` y no revalida`, async () => {
      respondeSiempre(422, { code, mensaje })

      const estado = await trasladarAction({}, form(UN_TRASLADO))

      expect(estado.error).toBe(mensaje)
      expect(estado.ok).toBeUndefined()
      expect(estado.token).toBeUndefined()
      expect(revalidatePath).not.toHaveBeenCalled()
    })
  }

  it('si `api/` no devuelve JSON, queda el genérico', async () => {
    vi.mocked(apiServerFetchRaw).mockImplementation(
      async () => new Response('502 Bad Gateway', { status: 502 }),
    )

    const estado = await trasladarAction({}, form(UN_TRASLADO))

    expect(estado.error).toBe('No pudimos hacer el traslado.')
  })
})

describe('anular un traslado', () => {
  it('va a la ruta del traslado, no a la del movimiento, con el motivo', async () => {
    respondeSiempre(200, CREADO)

    await anularTrasladoAction(
      {},
      form({ trasladoId: 'tr-1', motivo: 'lo pasé a la caja equivocada' }),
    )

    expect(loQueViajo()).toEqual({
      url: '/gastos/traslados/tr-1/anulacion',
      metodo: 'POST',
      cuerpo: { motivo: 'lo pasé a la caja equivocada' },
    })
  })

  it('si el destino ya gastó la plata, muestra lo que dice `api/`', async () => {
    respondeSiempre(422, {
      code: 'ANULAR_DEJARIA_SALDO_NEGATIVO',
      mensaje: 'anular el traslado dejaría Caja menor en -200000.00',
    })

    const estado = await anularTrasladoAction(
      {},
      form({ trasladoId: 'tr-1', motivo: 'no debió pasar' }),
    )

    expect(estado.error).toBe('anular el traslado dejaría Caja menor en -200000.00')
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('el éxito dice el monto que volvió', async () => {
    respondeSiempre(200, CREADO)

    const estado = await anularTrasladoAction(
      {},
      form({ trasladoId: 'tr-1', motivo: 'lo pasé a la caja equivocada' }),
    )

    expect(estado.ok).toContain('300.000')
    expect(revalidatePath).toHaveBeenCalledWith('/modulos/gastos')
  })
})
