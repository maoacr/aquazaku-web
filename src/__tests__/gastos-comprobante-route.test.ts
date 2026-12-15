import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/api-server', () => ({ getServerUser: vi.fn(), apiServerFetchRaw: vi.fn() }))

const { GET } = await import('@/app/(app)/modulos/gastos/comprobante/[id]/route')
const { apiServerFetchRaw, getServerUser } = await import('@/lib/api-server')

/**
 * Ver un comprobante — el Route Handler BFF (S4, D5).
 *
 * El browser no le habla a `api/` (ADR-0002): el enlace «Ver comprobante»
 * apunta acá, y acá se piden los bytes server-to-server y se reenvían tal cual,
 * con su tipo y su nombre. Los 403/404 de `api/` pasan con su status.
 */

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])

function pedir(id: string) {
  return GET(new Request(`http://localhost/modulos/gastos/comprobante/${id}`), {
    params: Promise.resolve({ id }),
  })
}

function conSesion() {
  vi.mocked(getServerUser).mockResolvedValue({ id: 'u-1' } as never)
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('ver un comprobante', () => {
  it('reenvía los bytes con su Content-Type y Content-Disposition', async () => {
    conSesion()
    vi.mocked(apiServerFetchRaw).mockResolvedValue(
      new Response(BYTES, {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'inline; filename="luz-octubre.pdf"',
        },
      }),
    )

    const res = await pedir('mov-1')

    expect(apiServerFetchRaw).toHaveBeenCalledWith('/gastos/movimientos/mov-1/comprobante')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toBe('inline; filename="luz-octubre.pdf"')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BYTES)
  })

  it.each([
    [404, 'Ese movimiento no tiene comprobante'],
    [403, 'No tiene permiso para ver esa cuenta'],
  ])('el %i de `api/` pasa con su status y su mensaje', async (status, mensaje) => {
    conSesion()
    vi.mocked(apiServerFetchRaw).mockResolvedValue(
      new Response(JSON.stringify({ code: 'X', mensaje }), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    )

    const res = await pedir('mov-1')

    expect(res.status).toBe(status)
    expect(await res.text()).toBe(mensaje)
    expect(res.headers.get('content-disposition')).toBeNull()
  })

  it('sin sesión responde 401 y no le pregunta a `api/`', async () => {
    vi.mocked(getServerUser).mockResolvedValue(null)

    const res = await pedir('mov-1')

    expect(res.status).toBe(401)
    expect(apiServerFetchRaw).not.toHaveBeenCalled()
  })

  it('un id con caracteres raros es 404 sin salir hacia `api/`', async () => {
    conSesion()

    const res = await pedir('..%2F..%2Fcuentas')

    expect(res.status).toBe(404)
    expect(apiServerFetchRaw).not.toHaveBeenCalled()
  })
})
