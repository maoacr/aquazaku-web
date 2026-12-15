import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContarLaCaja } from '@/components/gastos/contar-la-caja'
import { ConteosDeCaja } from '@/components/gastos/conteos-de-caja'
import { Libro } from '@/components/gastos/libro'
import type { ConteoDeCaja, CuentaConSaldo, MovimientoDeDinero } from '@/lib/api-types'

vi.mock('@/lib/api-server', () => ({ apiServerFetchRaw: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/app/(app)/modulos/gastos/actions', () => ({
  contarLaCajaAction: vi.fn(async () => ({})),
  aprobarConteoDeCajaAction: vi.fn(async () => ({})),
  rechazarConteoDeCajaAction: vi.fn(async () => ({})),
  anularMovimientoAction: vi.fn(async () => ({})),
  anularTrasladoAction: vi.fn(async () => ({})),
}))

const { contarLaCajaAction, aprobarConteoDeCajaAction, rechazarConteoDeCajaAction, anularMovimientoAction } =
  await import('@/app/(app)/modulos/gastos/actions')

/**
 * El conteo de cajas en la pantalla — M17, tramo 2 (S3, S5, D3, D4).
 *
 * Como en los demás tests de gastos, se aprieta el botón: lo que se afirma es
 * lo que el formulario le pasa al Server Action, campo por campo.
 */

const cuenta = (id: string, nombre: string, tipo: CuentaConSaldo['tipo'], saldo: string) =>
  ({
    id,
    nombre,
    tipo,
    banco: null,
    numero: null,
    tipoDeCuentaBancaria: null,
    activa: true,
    createdAt: '2026-11-01T12:00:00.000Z',
    saldo,
  }) satisfies CuentaConSaldo

const MAYOR = cuenta('c-mayor', 'Caja mayor', 'caja_mayor', '700000.00')
const MENOR = cuenta('c-menor', 'Caja menor', 'caja_menor', '300000.00')
const BANCO = cuenta('c-banco', 'Bancolombia ahorros', 'banco', '900000.00')
const CERRADA = { ...cuenta('c-cerrada', 'Caja vieja', 'caja_menor', '0.00'), activa: false }

const HOY = '2026-11-12'

const conteo = (parcial: Partial<ConteoDeCaja>): ConteoDeCaja => ({
  id: 'ar-1',
  cuentaId: MENOR.id,
  cuenta: MENOR.nombre,
  contado: '295000.00',
  saldoDelLibro: '300000.00',
  diferencia: '-5000.00',
  estado: 'pendiente',
  motivo: 'Faltó el vuelto de un botellón',
  contadoPor: 'u-pos',
  contadoPorNombre: 'Paula Caja',
  ocurridoEl: '2026-11-11',
  createdAt: '2026-11-11T22:00:00.000Z',
  resueltoPor: null,
  resueltoPorNombre: null,
  resueltoEl: null,
  notaDeResolucion: null,
  movimientoId: null,
  ...parcial,
})

const PENDIENTE = conteo({})
const APROBADO = conteo({
  id: 'ar-2',
  cuentaId: MAYOR.id,
  cuenta: MAYOR.nombre,
  contado: '710000.00',
  saldoDelLibro: '700000.00',
  diferencia: '10000.00',
  estado: 'aprobado',
  motivo: 'Un pago que no se registró',
  contadoPorNombre: 'Ana Admin',
  resueltoPor: 'u-admin',
  resueltoPorNombre: 'Ana Admin',
  resueltoEl: '2026-11-11T23:00:00.000Z',
  movimientoId: 'm-ajuste',
})

afterEach(() => {
  vi.clearAllMocks()
  vi.mocked(contarLaCajaAction).mockImplementation(async () => ({}))
  vi.mocked(aprobarConteoDeCajaAction).mockImplementation(async () => ({}))
  vi.mocked(rechazarConteoDeCajaAction).mockImplementation(async () => ({}))
})

function enviadoA(accion: typeof contarLaCajaAction): Record<string, string> {
  const fd = vi.mocked(accion).mock.calls[0]?.[1] as FormData
  return Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]))
}

describe('contar la caja una caja', () => {
  async function abrir(cuentas: CuentaConSaldo[] = [MAYOR, MENOR, BANCO, CERRADA]) {
    render(<ContarLaCaja cuentas={cuentas} hoy={HOY} />)
    await userEvent.click(screen.getByRole('button', { name: /Contar la caja/ }))
  }

  it('abre el modal, y antes de abrirlo el formulario no está', async () => {
    render(<ContarLaCaja cuentas={[MENOR]} hoy={HOY} />)

    expect(screen.queryByLabelText(/Qué caja/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Contar la caja/ }))

    expect(screen.getByLabelText(/Qué caja/)).toBeInTheDocument()
  })

  it('solo ofrece las cajas activas, nunca un banco', async () => {
    await abrir()

    const valores = within(screen.getByLabelText(/Qué caja/))
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value)

    expect(valores).toEqual(['', MAYOR.id, MENOR.id])
  })

  it('el pos, que solo ve la caja menor, solo puede contar la caja esa', async () => {
    await abrir([MENOR])

    const valores = within(screen.getByLabelText(/Qué caja/))
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value)

    expect(valores).toEqual(['', MENOR.id])
  })

  it('sin cajas para contar la caja el botón se apaga', () => {
    render(<ContarLaCaja cuentas={[BANCO]} hoy={HOY} />)

    expect(screen.getByRole('button', { name: /Contar la caja/ })).toBeDisabled()
  })

  it('muestra lo que dice el libro de la caja elegida', async () => {
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/Qué caja/), MENOR.id)

    expect(screen.getByText(/El libro dice/)).toHaveTextContent(/300\.000/)
  })

  it('si cuadra, dice que cuadra y no pide motivo', async () => {
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/Qué caja/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/Cuánto contó/), '300000')

    expect(screen.getByText('Cuadra con el libro.')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Por qué no cuadra/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Registrar el conteo' }))

    expect(enviadoA(contarLaCajaAction)).toEqual({
      cuentaId: MENOR.id,
      contado: '300000',
      ocurridoEl: HOY,
    })
  })

  it('un faltante se ve antes de enviar, y avisa que espera al administrador', async () => {
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/Qué caja/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/Cuánto contó/), '295000')

    expect(screen.getByText(/Faltante de/)).toHaveTextContent(/5\.000/)
    expect(screen.getByText(/aprobación de un administrador/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Por qué no cuadra/)).toBeRequired()
  })

  it('un sobrante también pide motivo', async () => {
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/Qué caja/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/Cuánto contó/), '310000')

    expect(screen.getByText(/Sobrante de/)).toHaveTextContent(/10\.000/)
    expect(screen.getByLabelText(/Por qué no cuadra/)).toBeRequired()
  })

  it('con diferencia y sin motivo no se envía', async () => {
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/Qué caja/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/Cuánto contó/), '295000')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar el conteo' }))

    expect(contarLaCajaAction).not.toHaveBeenCalled()
  })

  it('con diferencia manda el motivo', async () => {
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/Qué caja/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/Cuánto contó/), '295000')
    await userEvent.type(
      screen.getByLabelText(/Por qué no cuadra/),
      'Faltó el vuelto de un botellón',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Registrar el conteo' }))

    expect(enviadoA(contarLaCajaAction)).toEqual({
      cuentaId: MENOR.id,
      contado: '295000',
      ocurridoEl: HOY,
      motivo: 'Faltó el vuelto de un botellón',
    })
  })

  it('con un error se queda abierto y muestra el mensaje de `api/`', async () => {
    vi.mocked(contarLaCajaAction).mockResolvedValue({
      error: 'Caja menor ya tiene un conteo pendiente de aprobación',
    })
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/Qué caja/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/Cuánto contó/), '300000')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar el conteo' }))

    expect(
      screen.getByText('Caja menor ya tiene un conteo pendiente de aprobación'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/Qué caja/)).toBeInTheDocument()
  })

  it('se cierra cuando el conteo quedó registrado', async () => {
    vi.mocked(contarLaCajaAction).mockResolvedValue({ ok: 'Listo', token: 't-1' })
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/Qué caja/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/Cuánto contó/), '300000')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar el conteo' }))

    await waitFor(() => {
      expect(screen.queryByLabelText(/Qué caja/)).not.toBeInTheDocument()
    })
  })
})

describe('la lista de conteos de caja', () => {
  it('cada fila dice caja, fecha, contado, libro, diferencia, estado y quiénes', () => {
    render(<ConteosDeCaja conteosDeCaja={[PENDIENTE, APROBADO]} />)

    const [, filaPendiente, filaAprobado] = screen.getAllByRole('row')

    expect(filaPendiente).toHaveTextContent('Caja menor')
    expect(filaPendiente).toHaveTextContent('2026-11-11')
    expect(filaPendiente).toHaveTextContent(/295\.000/)
    expect(filaPendiente).toHaveTextContent(/300\.000/)
    expect(filaPendiente).toHaveTextContent(/Faltante/)
    expect(filaPendiente).toHaveTextContent('Pendiente')
    expect(filaPendiente).toHaveTextContent('Paula Caja')
    expect(filaPendiente).toHaveTextContent('Faltó el vuelto de un botellón')

    expect(filaAprobado).toHaveTextContent(/Sobrante/)
    expect(filaAprobado).toHaveTextContent('Aprobado')
    expect(filaAprobado).toHaveTextContent('Ana Admin')
  })

  it('los pendientes se resaltan', () => {
    render(<ConteosDeCaja conteosDeCaja={[PENDIENTE, APROBADO]} />)

    const [, filaPendiente, filaAprobado] = screen.getAllByRole('row')

    expect(filaPendiente).toHaveAttribute('data-pendiente', 'si')
    expect(filaAprobado).not.toHaveAttribute('data-pendiente')
  })

  it('sin permiso de aprobar no hay ni un botón', () => {
    render(<ConteosDeCaja conteosDeCaja={[PENDIENTE, APROBADO]} />)

    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('con permiso, solo los pendientes ofrecen aprobar y rechazar', () => {
    render(<ConteosDeCaja conteosDeCaja={[PENDIENTE, APROBADO]} puedeAprobar />)

    expect(screen.getAllByRole('button', { name: 'Aprobar' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Rechazar' })).toHaveLength(1)
  })

  it('aprobar pide confirmación, con nota opcional', async () => {
    render(<ConteosDeCaja conteosDeCaja={[PENDIENTE]} puedeAprobar />)

    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))

    expect(aprobarConteoDeCajaAction).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/Nota/)).not.toBeRequired()

    await userEvent.click(screen.getByRole('button', { name: 'Aprobar y ajustar el libro' }))

    expect(enviadoA(aprobarConteoDeCajaAction)).toEqual({ conteoId: 'ar-1', nota: '' })
  })

  it('si `api/` rechaza la aprobación, el mensaje queda en el modal', async () => {
    vi.mocked(aprobarConteoDeCajaAction).mockResolvedValue({
      error: 'el faltante de 5000.00 dejaría Caja menor en -2000.00',
    })
    render(<ConteosDeCaja conteosDeCaja={[PENDIENTE]} puedeAprobar />)

    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar y ajustar el libro' }))

    expect(
      screen.getByText('el faltante de 5000.00 dejaría Caja menor en -2000.00'),
    ).toBeInTheDocument()
  })

  it('rechazar exige nota', async () => {
    render(<ConteosDeCaja conteosDeCaja={[PENDIENTE]} puedeAprobar />)

    await userEvent.click(screen.getByRole('button', { name: 'Rechazar' }))

    expect(screen.getByLabelText(/Por qué se rechaza/)).toBeRequired()

    await userEvent.click(screen.getByRole('button', { name: 'Rechazar el conteo' }))
    expect(rechazarConteoDeCajaAction).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText(/Por qué se rechaza/), 'Se contó mal, repetir')
    await userEvent.click(screen.getByRole('button', { name: 'Rechazar el conteo' }))

    expect(enviadoA(rechazarConteoDeCajaAction)).toEqual({
      conteoId: 'ar-1',
      nota: 'Se contó mal, repetir',
    })
  })

  it('sin conteos de caja lo dice', () => {
    render(<ConteosDeCaja conteosDeCaja={[]} />)

    expect(screen.getByText('Todavía no hay conteos de caja')).toBeInTheDocument()
  })
})

describe('el libro con ajustes de conteo', () => {
  const ajuste = (tipo: 'sobrante_de_conteo' | 'faltante_de_conteo'): MovimientoDeDinero => ({
    id: `m-${tipo}`,
    cuentaId: MENOR.id,
    cuenta: MENOR.nombre,
    tipo,
    monto: '5000.00',
    efecto: tipo === 'faltante_de_conteo' ? '-5000.00' : '5000.00',
    ocurridoEl: '2026-11-11',
    concepto: 'ConteoDeCaja de caja',
    tipoDeEgreso: null,
    tipoDeIngreso: null,
    proveedor: null,
    beneficiario: null,
    numeroDeFactura: null,
    trasladoId: null,
    cuentaContraparteId: null,
    anulado: false,
    motivoAnulacion: null,
    createdAt: '2026-11-11T23:00:00.000Z',
  })

  it('se nombran como sobrante y faltante de conteo', () => {
    render(
      <Libro
        movimientos={[ajuste('sobrante_de_conteo'), ajuste('faltante_de_conteo')]}
        cuentas={[MENOR]}
      />,
    )

    expect(screen.getByText('Sobrante de conteo')).toBeInTheDocument()
    expect(screen.getByText('Faltante de conteo')).toBeInTheDocument()
  })

  it('no ofrecen la anulación suelta, ni con permiso de anular', () => {
    render(
      <Libro
        movimientos={[ajuste('sobrante_de_conteo'), ajuste('faltante_de_conteo')]}
        cuentas={[MENOR]}
        puedeAnular
        puedeAnularTraslados
      />,
    )

    expect(screen.queryByRole('button', { name: 'Anular' })).not.toBeInTheDocument()
    expect(anularMovimientoAction).not.toHaveBeenCalled()
  })
})
