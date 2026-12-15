import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  aprobarConteoDeCajaAction,
  contarLaCajaAction,
  rechazarConteoDeCajaAction,
} from '@/app/(app)/modulos/gastos/actions'

vi.mock('@/lib/api-server', () => ({ apiServerFetch: vi.fn(), apiServerFetchRaw: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const { apiServerFetchRaw } = await import('@/lib/api-server')
const { revalidatePath } = await import('next/cache')

/**
 * El conteo de cajas — M17, tramo 2 (S3, D4).
 *
 * Lo que puede romperse en silencio es la ruta y el cuerpo: un conteo que no
 * llega con su `contado` no tiene qué comparar, y una aprobación mandada a la
 * ruta del rechazo deja el libro sin ajustar.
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

const MENOR = '22222222-2222-2222-2222-222222222222'

const PENDIENTE = {
  id: 'ar-1',
  cuentaId: MENOR,
  contado: '295000.00',
  saldoDelLibro: '300000.00',
  diferencia: '-5000.00',
  estado: 'pendiente',
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('contar la caja una caja', () => {
  it('con diferencia: POST /conteos-de-caja con los cuatro campos', async () => {
    respondeSiempre(201, PENDIENTE)

    await contarLaCajaAction(
      {},
      form({
        cuentaId: MENOR,
        contado: '295000',
        ocurridoEl: '2026-11-10',
        motivo: 'Faltó el vuelto de un botellón',
      }),
    )

    expect(loQueViajo()).toEqual({
      url: '/conteos-de-caja',
      metodo: 'POST',
      cuerpo: {
        cuentaId: MENOR,
        contado: '295000',
        ocurridoEl: '2026-11-10',
        motivo: 'Faltó el vuelto de un botellón',
      },
    })
  })

  it('cuadrado: el motivo vacío no viaja', async () => {
    respondeSiempre(201, { ...PENDIENTE, contado: '300000.00', diferencia: '0.00', estado: 'cuadrado' })

    await contarLaCajaAction(
      {},
      form({ cuentaId: MENOR, contado: '300000', ocurridoEl: '2026-11-10', motivo: '  ' }),
    )

    expect(loQueViajo().cuerpo).toEqual({
      cuentaId: MENOR,
      contado: '300000',
      ocurridoEl: '2026-11-10',
    })
  })

  it('cuadrado: el éxito lo dice y revalida', async () => {
    respondeSiempre(201, { ...PENDIENTE, contado: '300000.00', diferencia: '0.00', estado: 'cuadrado' })

    const estado = await contarLaCajaAction(
      {},
      form({ cuentaId: MENOR, contado: '300000', ocurridoEl: '2026-11-10' }),
    )

    expect(estado.ok).toBe('ConteoDeCaja registrado: la caja cuadra con el libro.')
    expect(estado.token).toBeTruthy()
    expect(revalidatePath).toHaveBeenCalledWith('/modulos/gastos')
  })

  it('con diferencia: el éxito dice que espera la aprobación', async () => {
    respondeSiempre(201, PENDIENTE)

    const estado = await contarLaCajaAction(
      {},
      form({ cuentaId: MENOR, contado: '295000', ocurridoEl: '2026-11-10', motivo: 'no cuadró' }),
    )

    expect(estado.ok).toMatch(/^ConteoDeCaja registrado con un faltante de \$\s?5\.000\./)
    expect(estado.ok).toContain('Espera la aprobación de un administrador.')
  })

  it('un rechazo de `api/` pasa con su mensaje y no revalida', async () => {
    respondeSiempre(409, {
      code: 'CONTEO_PENDIENTE',
      mensaje: 'Caja menor ya tiene un conteo pendiente de aprobación',
    })

    const estado = await contarLaCajaAction(
      {},
      form({ cuentaId: MENOR, contado: '295000', ocurridoEl: '2026-11-10', motivo: 'no cuadró' }),
    )

    expect(estado.error).toBe('Caja menor ya tiene un conteo pendiente de aprobación')
    expect(estado.ok).toBeUndefined()
    expect(estado.token).toBeUndefined()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('si `api/` no devuelve JSON, queda el genérico', async () => {
    vi.mocked(apiServerFetchRaw).mockImplementation(
      async () => new Response('502 Bad Gateway', { status: 502 }),
    )

    const estado = await contarLaCajaAction(
      {},
      form({ cuentaId: MENOR, contado: '1', ocurridoEl: '2026-11-10' }),
    )

    expect(estado.error).toBe('No pudimos registrar el conteo.')
  })
})

describe('aprobar un conteo', () => {
  it('POST /conteos-de-caja/:id/aprobacion con la nota', async () => {
    respondeSiempre(200, { ...PENDIENTE, estado: 'aprobado' })

    await aprobarConteoDeCajaAction({}, form({ conteoId: 'ar-1', nota: 'Revisado con la cajera' }))

    expect(loQueViajo()).toEqual({
      url: '/conteos-de-caja/ar-1/aprobacion',
      metodo: 'POST',
      cuerpo: { nota: 'Revisado con la cajera' },
    })
  })

  it('sin nota viaja un cuerpo vacío', async () => {
    respondeSiempre(200, { ...PENDIENTE, estado: 'aprobado' })

    await aprobarConteoDeCajaAction({}, form({ conteoId: 'ar-1', nota: '' }))

    expect(loQueViajo().cuerpo).toEqual({})
  })

  it('el éxito lo dice y revalida', async () => {
    respondeSiempre(200, { ...PENDIENTE, estado: 'aprobado' })

    const estado = await aprobarConteoDeCajaAction({}, form({ conteoId: 'ar-1' }))

    expect(estado.ok).toBe('ConteoDeCaja aprobado: el libro quedó ajustado.')
    expect(revalidatePath).toHaveBeenCalledWith('/modulos/gastos')
  })

  it('un faltante que dejaría la caja en negativo muestra lo que dice `api/`', async () => {
    respondeSiempre(422, {
      code: 'SALDO_INSUFICIENTE',
      mensaje: 'el faltante de 5000.00 dejaría Caja menor en -2000.00',
    })

    const estado = await aprobarConteoDeCajaAction({}, form({ conteoId: 'ar-1' }))

    expect(estado.error).toBe('el faltante de 5000.00 dejaría Caja menor en -2000.00')
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('rechazar un conteo', () => {
  it('POST /conteos-de-caja/:id/rechazo con la nota', async () => {
    respondeSiempre(200, { ...PENDIENTE, estado: 'rechazado' })

    await rechazarConteoDeCajaAction({}, form({ conteoId: 'ar-1', nota: 'Se contó mal, repetir' }))

    expect(loQueViajo()).toEqual({
      url: '/conteos-de-caja/ar-1/rechazo',
      metodo: 'POST',
      cuerpo: { nota: 'Se contó mal, repetir' },
    })
  })

  it('el éxito lo dice y revalida', async () => {
    respondeSiempre(200, { ...PENDIENTE, estado: 'rechazado' })

    const estado = await rechazarConteoDeCajaAction({}, form({ conteoId: 'ar-1', nota: 'repetir' }))

    expect(estado.ok).toBe('ConteoDeCaja rechazado: el libro no cambió.')
    expect(revalidatePath).toHaveBeenCalledWith('/modulos/gastos')
  })

  it('un rechazo de `api/` pasa con su mensaje', async () => {
    respondeSiempre(409, { code: 'CONTEO_RESUELTO', mensaje: 'el conteo ya fue resuelto' })

    const estado = await rechazarConteoDeCajaAction({}, form({ conteoId: 'ar-1', nota: 'repetir' }))

    expect(estado.error).toBe('el conteo ya fue resuelto')
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
