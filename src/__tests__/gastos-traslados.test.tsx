import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Libro } from '@/components/gastos/libro'
import { Trasladar } from '@/components/gastos/trasladar'
import type { CuentaConSaldo, MovimientoDeDinero } from '@/lib/api-types'

vi.mock('@/lib/api-server', () => ({ apiServerFetchRaw: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/app/(app)/modulos/gastos/actions', () => ({
  trasladarAction: vi.fn(async () => ({})),
  anularTrasladoAction: vi.fn(async () => ({})),
  anularMovimientoAction: vi.fn(async () => ({})),
}))

const { trasladarAction, anularTrasladoAction, anularMovimientoAction } = await import(
  '@/app/(app)/modulos/gastos/actions'
)

/**
 * Trasladar y anular un traslado desde la pantalla — M17, tramo 2 (S2).
 *
 * Como en `gastos-modal.test.tsx`, se aprieta el botón: lo que se afirma es lo
 * que el formulario le pasa al Server Action, campo por campo.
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

const MAYOR = cuenta('c-mayor', 'Caja mayor', 'caja_mayor', '1000000.00')
const MENOR = cuenta('c-menor', 'Caja menor', 'caja_menor', '0.00')
const CERRADA = { ...cuenta('c-cerrada', 'Banco cerrado', 'banco', '0.00'), activa: false }

const HOY = '2026-11-12'

const fila = (parcial: Partial<MovimientoDeDinero>): MovimientoDeDinero => ({
  id: 'm-1',
  cuentaId: MAYOR.id,
  cuenta: MAYOR.nombre,
  tipo: 'egreso',
  monto: '80000.00',
  efecto: '-80000.00',
  ocurridoEl: '2026-11-10',
  concepto: 'Recibo de la luz',
  tipoDeEgreso: 'energia',
  tipoDeIngreso: null,
  proveedor: null,
  beneficiario: null,
  numeroDeFactura: null,
  trasladoId: null,
  cuentaContraparteId: null,
  anulado: false,
  motivoAnulacion: null,
  createdAt: '2026-11-10T12:00:00.000Z',
  ...parcial,
})

const SALIDA = fila({
  id: 'm-salida',
  tipo: 'traslado_salida',
  monto: '300000.00',
  efecto: '-300000.00',
  concepto: 'Base de la semana',
  tipoDeEgreso: null,
  trasladoId: 'tr-1',
  cuentaContraparteId: MENOR.id,
})

const ENTRADA = fila({
  id: 'm-entrada',
  cuentaId: MENOR.id,
  cuenta: MENOR.nombre,
  tipo: 'traslado_entrada',
  monto: '300000.00',
  efecto: '300000.00',
  concepto: 'Base de la semana',
  tipoDeEgreso: null,
  trasladoId: 'tr-1',
  cuentaContraparteId: MAYOR.id,
})

afterEach(() => {
  vi.clearAllMocks()
  vi.mocked(trasladarAction).mockImplementation(async () => ({}))
})

function enviadoA(accion: typeof trasladarAction): Record<string, string> {
  const fd = vi.mocked(accion).mock.calls[0]?.[1] as FormData
  return Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]))
}

describe('el botón de trasladar', () => {
  async function abrir(cuentas: CuentaConSaldo[] = [MAYOR, MENOR, CERRADA]) {
    render(<Trasladar cuentas={cuentas} hoy={HOY} />)
    await userEvent.click(screen.getByRole('button', { name: /Trasladar/ }))
  }

  it('abre el modal, y antes de abrirlo el formulario no está', async () => {
    render(<Trasladar cuentas={[MAYOR, MENOR]} hoy={HOY} />)

    expect(screen.queryByLabelText(/De qué cuenta sale/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Trasladar/ }))

    expect(screen.getByLabelText(/De qué cuenta sale/)).toBeInTheDocument()
  })

  it('manda los cinco campos que pide `api/`', async () => {
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/De qué cuenta sale/), MAYOR.id)
    await userEvent.selectOptions(screen.getByLabelText(/A qué cuenta entra/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/^Cuánto/), '300000')
    await userEvent.type(screen.getByLabelText(/Concepto/), 'Base de la semana')
    await userEvent.click(screen.getByRole('button', { name: 'Hacer el traslado' }))

    expect(enviadoA(trasladarAction)).toEqual({
      cuentaOrigenId: MAYOR.id,
      cuentaDestinoId: MENOR.id,
      monto: '300000',
      ocurridoEl: HOY,
      concepto: 'Base de la semana',
    })
  })

  /*
   * El origen tiene que tener plata y estar activa; el destino, estar activa y
   * no ser el origen. `api/` igual lo rechaza: esto evita ofrecer el error.
   */
  it('el destino no ofrece el origen ni cuentas inactivas', async () => {
    await abrir()

    const origen = screen.getByLabelText(/De qué cuenta sale/)
    const valoresOrigen = within(origen)
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value)
    expect(valoresOrigen).toEqual(['', MAYOR.id])

    await userEvent.selectOptions(origen, MAYOR.id)

    const valoresDestino = within(screen.getByLabelText(/A qué cuenta entra/))
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value)
    expect(valoresDestino).toEqual(['', MENOR.id])
  })

  it('con un error se queda abierto y muestra el mensaje de `api/`', async () => {
    vi.mocked(trasladarAction).mockResolvedValue({
      error: 'Caja mayor tiene 100000.00 y el traslado es de 300000.00',
    })
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/De qué cuenta sale/), MAYOR.id)
    await userEvent.selectOptions(screen.getByLabelText(/A qué cuenta entra/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/^Cuánto/), '300000')
    await userEvent.type(screen.getByLabelText(/Concepto/), 'Base de la semana')
    await userEvent.click(screen.getByRole('button', { name: 'Hacer el traslado' }))

    expect(
      screen.getByText('Caja mayor tiene 100000.00 y el traslado es de 300000.00'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/De qué cuenta sale/)).toBeInTheDocument()
  })

  it('se cierra cuando el traslado quedó registrado', async () => {
    vi.mocked(trasladarAction).mockResolvedValue({ ok: 'Listo', token: 't-1' })
    await abrir()

    await userEvent.selectOptions(screen.getByLabelText(/De qué cuenta sale/), MAYOR.id)
    await userEvent.selectOptions(screen.getByLabelText(/A qué cuenta entra/), MENOR.id)
    await userEvent.type(screen.getByLabelText(/^Cuánto/), '300000')
    await userEvent.type(screen.getByLabelText(/Concepto/), 'Base de la semana')
    await userEvent.click(screen.getByRole('button', { name: 'Hacer el traslado' }))

    await waitFor(() => {
      expect(screen.queryByLabelText(/De qué cuenta sale/)).not.toBeInTheDocument()
    })
  })

  it('se apaga si ninguna cuenta tiene plata para mover', () => {
    render(<Trasladar cuentas={[{ ...MAYOR, saldo: '0.00' }, MENOR]} hoy={HOY} />)

    expect(screen.getByRole('button', { name: /Trasladar/ })).toBeDisabled()
  })
})

describe('el libro con traslados', () => {
  it('cada pata dice cuál es la otra cuenta', () => {
    render(
      <Libro
        movimientos={[SALIDA, ENTRADA]}
        cuentas={[MAYOR, MENOR]}
        puedeAnular
        puedeAnularTraslados
      />,
    )

    expect(screen.getByText('Traslado a Caja menor')).toBeInTheDocument()
    expect(screen.getByText('Traslado desde Caja mayor')).toBeInTheDocument()
  })

  /* El `pos` no ve la caja mayor: la contraparte no tiene nombre que mostrar. */
  it('si la contraparte no está entre las cuentas visibles, no inventa un nombre', () => {
    render(<Libro movimientos={[ENTRADA]} cuentas={[MENOR]} />)

    expect(screen.getByText('Traslado desde otra cuenta')).toBeInTheDocument()
  })

  it('anular una pata anula el traslado entero, por su ruta', async () => {
    render(
      <Libro
        movimientos={[SALIDA]}
        cuentas={[MAYOR, MENOR]}
        puedeAnular
        puedeAnularTraslados
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Anular' }))

    expect(screen.getByText(/las dos cuentas/)).toBeInTheDocument()

    await userEvent.type(
      screen.getByLabelText(/Por qué se anula/),
      'lo pasé a la caja equivocada',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Anular el traslado' }))

    expect(enviadoA(anularTrasladoAction)).toEqual({
      trasladoId: 'tr-1',
      motivo: 'lo pasé a la caja equivocada',
    })
    expect(anularMovimientoAction).not.toHaveBeenCalled()
  })

  it('un movimiento que no es traslado sigue por la anulación de siempre', async () => {
    render(<Libro movimientos={[fila({})]} cuentas={[MAYOR]} puedeAnular puedeAnularTraslados />)

    await userEvent.click(screen.getByRole('button', { name: 'Anular' }))
    await userEvent.type(
      screen.getByLabelText(/Por qué se anula/),
      'quedó registrado dos veces',
    )
    await userEvent.click(screen.getAllByRole('button', { name: 'Anular' }).at(-1)!)

    expect(enviadoA(anularMovimientoAction as typeof trasladarAction)).toEqual({
      movimientoId: 'm-1',
      motivo: 'quedó registrado dos veces',
    })
    expect(anularTrasladoAction).not.toHaveBeenCalled()
  })

  it('sin permiso de anular no hay botón, pero lo anulado se sigue leyendo', () => {
    render(
      <Libro
        movimientos={[SALIDA, fila({ id: 'm-2', anulado: true, motivoAnulacion: 'duplicado' })]}
        cuentas={[MAYOR, MENOR]}
      />,
    )

    expect(screen.queryByRole('button', { name: 'Anular' })).not.toBeInTheDocument()
    expect(screen.getByText('Anulado: duplicado')).toBeInTheDocument()
  })
})
