import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  adjuntarComprobanteAction,
  registrarGastoAction,
} from '@/app/(app)/modulos/gastos/actions'
import { pesos } from '@/lib/plata'

vi.mock('@/lib/api-server', () => ({ apiServerFetch: vi.fn(), apiServerFetchRaw: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const { apiServerFetchRaw } = await import('@/lib/api-server')
const { revalidatePath } = await import('next/cache')

/**
 * Comprobantes y factura repetida en el Server Action — M17, tramo 2 (S4, D5).
 *
 * Lo que se afirma es lo que VIAJA a `api/`: el egreso primero, y el
 * comprobante después, en base64, contra el id que devolvió el egreso. El
 * archivo nunca viaja dentro del cuerpo del egreso.
 */

const UN_GASTO = {
  cuentaId: '11111111-1111-1111-1111-111111111111',
  tipoDeEgreso: 'energia',
  monto: '80000',
  ocurridoEl: '2026-11-10',
  concepto: 'Recibo de la luz de octubre',
}

const BYTES_PDF = '%PDF-1.4 recibo de la luz'

function form(campos: Record<string, string>, archivo?: File): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(campos)) fd.set(k, v)
  if (archivo) fd.set('comprobante', archivo)
  return fd
}

const pdf = () => new File([BYTES_PDF], 'luz-octubre.pdf', { type: 'application/pdf' })

function respuesta(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Una respuesta por llamada, en orden. */
function responde(...respuestas: Response[]): void {
  const cola = [...respuestas]
  vi.mocked(apiServerFetchRaw).mockImplementation(async () => {
    const siguiente = cola.shift()
    if (!siguiente) throw new Error('llamada a api/ no esperada')
    return siguiente
  })
}

function llamada(n: number): { url: string; metodo: string; cuerpo: Record<string, unknown> } {
  const [url, opciones] = vi.mocked(apiServerFetchRaw).mock.calls[n] as [string, RequestInit]

  return {
    url,
    metodo: String(opciones.method),
    cuerpo: JSON.parse(String(opciones.body)) as Record<string, unknown>,
  }
}

const COINCIDENCIAS = [
  {
    id: 'm-9',
    ocurridoEl: '2026-11-02',
    monto: '80000.00',
    cuenta: 'Caja menor',
    tipoDeEgreso: 'energia',
  },
]

afterEach(() => {
  vi.clearAllMocks()
})

describe('registrar un gasto con comprobante', () => {
  it('manda el egreso y después el comprobante en base64, con los cuerpos exactos', async () => {
    responde(respuesta(201, { id: 'mov-1', monto: '80000.00' }), respuesta(201, {}))

    const estado = await registrarGastoAction({}, form(UN_GASTO, pdf()))

    expect(apiServerFetchRaw).toHaveBeenCalledTimes(2)
    expect(llamada(0)).toEqual({ url: '/gastos/egresos', metodo: 'POST', cuerpo: UN_GASTO })
    expect(llamada(1)).toEqual({
      url: '/gastos/movimientos/mov-1/comprobante',
      metodo: 'POST',
      cuerpo: {
        nombre: 'luz-octubre.pdf',
        tipoMime: 'application/pdf',
        contenidoBase64: Buffer.from(BYTES_PDF).toString('base64'),
      },
    })
    expect(estado.ok).toBe(`Gasto de ${pesos('80000')} registrado, con su comprobante.`)
    expect(estado.token).toBeTruthy()
    expect(revalidatePath).toHaveBeenCalledWith('/modulos/gastos')
  })

  /* El navegador manda un archivo vacío y sin nombre cuando no eligieron ninguno. */
  it('sin archivo elegido no sube nada', async () => {
    responde(respuesta(201, { id: 'mov-1', monto: '80000.00' }))

    const estado = await registrarGastoAction(
      {},
      form(UN_GASTO, new File([], '', { type: 'application/octet-stream' })),
    )

    expect(apiServerFetchRaw).toHaveBeenCalledTimes(1)
    expect(llamada(0).cuerpo).toEqual(UN_GASTO)
    expect(estado.ok).toBe(`Gasto de ${pesos('80000')} registrado.`)
  })

  /*
   * El gasto YA quedó en el libro. Decir «no pudimos registrar» invitaría a
   * cargarlo otra vez — y serían dos gastos.
   */
  it('si el comprobante falla, avisa que el gasto quedó sin comprobante', async () => {
    responde(
      respuesta(201, { id: 'mov-1', monto: '80000.00' }),
      respuesta(422, { code: 'ARCHIVO_INVALIDO', mensaje: 'El archivo no es un PDF válido' }),
    )

    const estado = await registrarGastoAction({}, form(UN_GASTO, pdf()))

    expect(estado.error).toBeUndefined()
    expect(estado.token).toBeUndefined()
    expect(estado.sinComprobante).toEqual({
      movimientoId: 'mov-1',
      mensaje:
        `El gasto de ${pesos('80000')} quedó registrado, pero sin comprobante: El archivo no es un PDF válido`,
    })
    expect(revalidatePath).toHaveBeenCalledWith('/modulos/gastos')
  })

  it('un archivo de más de 5 MB se rechaza antes de registrar nada', async () => {
    const grande = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'foto.png', {
      type: 'image/png',
    })

    const estado = await registrarGastoAction({}, form(UN_GASTO, grande))

    expect(apiServerFetchRaw).not.toHaveBeenCalled()
    expect(estado.error).toBe('El comprobante pesa más de 5 MB. Suba un archivo más liviano.')
  })

  it('un tipo de archivo que no es PDF ni imagen se rechaza antes de registrar nada', async () => {
    const texto = new File(['hola'], 'notas.txt', { type: 'text/plain' })

    const estado = await registrarGastoAction({}, form(UN_GASTO, texto))

    expect(apiServerFetchRaw).not.toHaveBeenCalled()
    expect(estado.error).toBe('El comprobante tiene que ser PDF, JPG, PNG o WebP.')
  })
})

describe('factura repetida', () => {
  it('un 409 FACTURA_REPETIDA devuelve las coincidencias y no sube el comprobante', async () => {
    responde(
      respuesta(409, {
        code: 'FACTURA_REPETIDA',
        mensaje: 'La factura FV-1024 ya está registrada.',
        coincidencias: COINCIDENCIAS,
      }),
    )

    const estado = await registrarGastoAction(
      {},
      form({ ...UN_GASTO, numeroDeFactura: 'FV-1024' }, pdf()),
    )

    expect(apiServerFetchRaw).toHaveBeenCalledTimes(1)
    expect(estado.facturaRepetida).toEqual({
      mensaje: 'La factura FV-1024 ya está registrada.',
      coincidencias: COINCIDENCIAS,
    })
    expect(estado.error).toBeUndefined()
    expect(estado.token).toBeUndefined()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('«Registrar igual» manda `confirmarFacturaRepetida: true`', async () => {
    responde(respuesta(201, { id: 'mov-2', monto: '80000.00' }))

    await registrarGastoAction(
      {},
      form({ ...UN_GASTO, numeroDeFactura: 'FV-1024', confirmarFacturaRepetida: 'si' }),
    )

    expect(llamada(0).cuerpo).toEqual({
      ...UN_GASTO,
      numeroDeFactura: 'FV-1024',
      confirmarFacturaRepetida: true,
    })
  })

  it('un 409 con otro código es un error común, con el mensaje de `api/`', async () => {
    responde(respuesta(409, { code: 'OTRA_COSA', mensaje: 'La cuenta está inactiva' }))

    const estado = await registrarGastoAction({}, form(UN_GASTO))

    expect(estado.error).toBe('La cuenta está inactiva')
    expect(estado.facturaRepetida).toBeUndefined()
  })
})

describe('adjuntar un comprobante después', () => {
  it('sube el archivo al movimiento, con el cuerpo exacto', async () => {
    responde(respuesta(201, {}))

    const fd = form({ movimientoId: 'mov-1' }, pdf())
    const estado = await adjuntarComprobanteAction({}, fd)

    expect(llamada(0)).toEqual({
      url: '/gastos/movimientos/mov-1/comprobante',
      metodo: 'POST',
      cuerpo: {
        nombre: 'luz-octubre.pdf',
        tipoMime: 'application/pdf',
        contenidoBase64: Buffer.from(BYTES_PDF).toString('base64'),
      },
    })
    expect(estado.ok).toBe('Comprobante adjuntado.')
    expect(estado.token).toBeTruthy()
    expect(revalidatePath).toHaveBeenCalledWith('/modulos/gastos')
  })

  it('el 409 de «ya tiene uno» pasa con el mensaje de `api/`', async () => {
    responde(respuesta(409, { code: 'YA_TIENE_COMPROBANTE', mensaje: 'Ya tiene comprobante' }))

    const estado = await adjuntarComprobanteAction({}, form({ movimientoId: 'mov-1' }, pdf()))

    expect(estado.error).toBe('Ya tiene comprobante')
  })

  it('sin archivo no llama a `api/`', async () => {
    const estado = await adjuntarComprobanteAction({}, form({ movimientoId: 'mov-1' }))

    expect(apiServerFetchRaw).not.toHaveBeenCalled()
    expect(estado.error).toBe('Elija el archivo del comprobante.')
  })
})
