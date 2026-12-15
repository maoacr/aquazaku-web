import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RegistrarGasto } from '@/components/gastos/registrar-gasto'
import type { CuentaConSaldo } from '@/lib/api-types'

vi.mock('@/lib/api-server', () => ({ apiServerFetchRaw: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/app/(app)/modulos/gastos/actions', () => ({
  registrarGastoAction: vi.fn(async () => ({})),
  adjuntarComprobanteAction: vi.fn(async () => ({})),
}))

const { registrarGastoAction, adjuntarComprobanteAction } = await import(
  '@/app/(app)/modulos/gastos/actions'
)

/**
 * El comprobante y la factura repetida en el modal de «Registrar pago» —
 * M17, tramo 2 (S4, D5).
 */

const cajaMenor: CuentaConSaldo = {
  id: 'c-1',
  nombre: 'Caja menor',
  tipo: 'caja_menor',
  banco: null,
  numero: null,
  tipoDeCuentaBancaria: null,
  activa: true,
  createdAt: '2026-11-01T12:00:00.000Z',
  saldo: '500000.00',
}

const HOY = '2026-11-12'
const CINCO_MB = 5 * 1024 * 1024

afterEach(() => {
  vi.clearAllMocks()
  vi.mocked(registrarGastoAction).mockImplementation(async () => ({}))
  vi.mocked(adjuntarComprobanteAction).mockImplementation(async () => ({}))
})

function enviado(n = 0): FormData {
  return vi.mocked(registrarGastoAction).mock.calls[n]?.[1] as FormData
}

async function abrirYLlenar() {
  render(<RegistrarGasto cuentas={[cajaMenor]} proveedores={[]} hoy={HOY} />)
  await userEvent.click(screen.getByRole('button', { name: /Registrar pago/ }))

  await userEvent.selectOptions(screen.getByLabelText(/Qué se pagó/), 'energia')
  await userEvent.type(screen.getByLabelText(/^Cuánto/), '80000')
  await userEvent.type(screen.getByLabelText(/Concepto/), 'Recibo de la luz')
  await userEvent.type(screen.getByLabelText(/Factura/), 'FV-1024')
}

describe('el comprobante en el formulario', () => {
  it('acepta PDF e imágenes, y el archivo elegido viaja al Server Action', async () => {
    await abrirYLlenar()

    const campo = screen.getByLabelText(/Comprobante/)
    expect(campo).toHaveAttribute('type', 'file')
    expect(campo).toHaveAttribute('accept', 'application/pdf,image/jpeg,image/png,image/webp')

    const archivo = new File(['%PDF-1.4'], 'luz.pdf', { type: 'application/pdf' })
    await userEvent.upload(campo, archivo)
    await userEvent.click(screen.getByRole('button', { name: 'Registrar el pago' }))

    const viajo = enviado().get('comprobante') as File
    expect(viajo.name).toBe('luz.pdf')
    expect(viajo.size).toBe(archivo.size)
  })

  it('un archivo de más de 5 MB se rechaza en el navegador y no viaja', async () => {
    await abrirYLlenar()

    const grande = new File([new Uint8Array(CINCO_MB + 1)], 'foto.png', { type: 'image/png' })
    await userEvent.upload(screen.getByLabelText(/Comprobante/), grande)

    expect(
      screen.getByText('El comprobante pesa más de 5 MB. Suba un archivo más liviano.'),
    ).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Registrar el pago' }))

    const viajo = enviado().get('comprobante') as File | null
    expect(viajo === null || viajo.size === 0).toBe(true)
  })

  it('un archivo de 5 MB justos se acepta', async () => {
    await abrirYLlenar()

    const justo = new File([new Uint8Array(CINCO_MB)], 'foto.png', { type: 'image/png' })
    await userEvent.upload(screen.getByLabelText(/Comprobante/), justo)

    expect(screen.queryByText(/pesa más de 5 MB/)).not.toBeInTheDocument()
  })
})

describe('factura repetida', () => {
  const repetida = {
    facturaRepetida: {
      mensaje: 'La factura FV-1024 ya está registrada.',
      coincidencias: [
        {
          id: 'm-9',
          ocurridoEl: '2026-11-02',
          monto: '80000.00',
          cuenta: 'Caja mayor',
          tipoDeEgreso: 'energia' as const,
        },
      ],
    },
  }

  it('muestra el aviso con las coincidencias, y «Registrar igual» reenvía con la confirmación', async () => {
    vi.mocked(registrarGastoAction).mockResolvedValueOnce(repetida)
    await abrirYLlenar()

    await userEvent.click(screen.getByRole('button', { name: 'Registrar el pago' }))

    const aviso = await screen.findByRole('region', { name: /factura ya está registrada/i })
    expect(within(aviso).getByText('La factura FV-1024 ya está registrada.')).toBeInTheDocument()
    const fila = within(aviso).getByRole('listitem')
    expect(fila).toHaveTextContent('2026-11-02')
    expect(fila).toHaveTextContent('Caja mayor')
    expect(fila).toHaveTextContent('Energía')
    expect(fila).toHaveTextContent(/80\.000$/)

    expect(enviado(0).get('confirmarFacturaRepetida')).toBeNull()

    await userEvent.click(within(aviso).getByRole('button', { name: 'Registrar igual' }))

    await waitFor(() => expect(registrarGastoAction).toHaveBeenCalledTimes(2))
    const segundo = enviado(1)
    expect(segundo.get('confirmarFacturaRepetida')).toBe('si')
    expect(segundo.get('monto')).toBe('80000')
    expect(segundo.get('concepto')).toBe('Recibo de la luz')
    expect(segundo.get('numeroDeFactura')).toBe('FV-1024')
    expect(segundo.get('tipoDeEgreso')).toBe('energia')
    expect(segundo.get('cuentaId')).toBe('c-1')
  })
})

describe('el gasto quedó registrado pero el comprobante no', () => {
  it('lo dice, no deja registrar otra vez, y ofrece adjuntarlo', async () => {
    vi.mocked(registrarGastoAction).mockResolvedValueOnce({
      sinComprobante: {
        movimientoId: 'mov-1',
        mensaje: 'El gasto de $ 80.000 quedó registrado, pero sin comprobante: no es un PDF',
      },
    })
    await abrirYLlenar()

    await userEvent.click(screen.getByRole('button', { name: 'Registrar el pago' }))

    expect(
      await screen.findByText(
        'El gasto de $ 80.000 quedó registrado, pero sin comprobante: no es un PDF',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registrar el pago' })).not.toBeInTheDocument()
    expect(screen.getByText(/después desde el libro/)).toBeInTheDocument()

    const archivo = new File(['%PDF-1.4'], 'luz.pdf', { type: 'application/pdf' })
    await userEvent.upload(screen.getByLabelText(/Comprobante/), archivo)
    await userEvent.click(screen.getByRole('button', { name: 'Adjuntar comprobante' }))

    const fd = vi.mocked(adjuntarComprobanteAction).mock.calls[0]?.[1] as FormData
    expect(fd.get('movimientoId')).toBe('mov-1')
    expect((fd.get('comprobante') as File).name).toBe('luz.pdf')
  })
})
