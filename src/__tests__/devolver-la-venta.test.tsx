import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DevolverLaVenta } from '@/components/ventas/devolver-la-venta'
import type {
  CuentaConSaldo,
  Producto,
  VentaConDetalle,
  VentaDelListado,
} from '@/lib/api-types'

vi.mock('@/app/(app)/modulos/ventas/actions', () => ({
  ventaParaDevolverAction: vi.fn(),
  /*
   * El mock devuelve un `EstadoDeFormulario`, no `undefined`: `useActionState`
   * toma lo que devuelve la acción COMO el estado nuevo, y un `vi.fn()` pelado
   * revienta el hook del aviso — un fallo del mock que se lee igual que un bug
   * del formulario.
   */
  registrarDevolucionAction: vi.fn(async () => ({})),
}))

const { ventaParaDevolverAction, registrarDevolucionAction } = await import(
  '@/app/(app)/modulos/ventas/actions'
)

/**
 * La pantalla de la devolución — RN-VEN-10 y RN-GAS-22.
 *
 * ── Qué vigila este archivo ─────────────────────────────────────────────────
 *
 * Que el formulario no ofrezca lo que `api/` va a rechazar. Las tres puertas
 * son el tope de lo no devuelto (`DEVUELVE_DE_MAS`), la cuenta que falta en una
 * venta cobrada en el acto (`CUENTA_REQUERIDA`) y la cuenta que sobra en una a
 * crédito (`CUENTA_SIN_PAGO`). Las tres se pueden saber antes de viajar, y las
 * tres vuelven como un 422 que quien atiende no puede explicar.
 *
 * Y que los campos lleguen con el nombre que el Server Action lee: el
 * formulario se arma acá y el cuerpo se arma allá, y entre los dos no hay
 * typecheck que los ate.
 */

const VENTA = {
  id: 'v1',
  clienteNombre: 'Yeimy Padilla',
  medioDePago: 'efectivo',
  total: '60000.00',
  estado: 'confirmada',
  tipo: 'producto',
} as unknown as VentaDelListado

const DETALLE: VentaConDetalle = {
  ...VENTA,
  lineas: [
    {
      id: 'l1',
      ventaId: 'v1',
      productoId: 'p1',
      loteId: 'lote-1',
      cantidad: 5,
      precioFinal: '10000.00',
      precioManual: false,
    },
    {
      id: 'l2',
      ventaId: 'v1',
      productoId: 'p2',
      loteId: 'lote-2',
      cantidad: 2,
      precioFinal: '5000.00',
      precioManual: false,
    },
  ],
  devoluciones: [
    {
      id: 'd1',
      ventaOrigenId: 'v1',
      lineaId: 'l1',
      cantidad: 4,
      estadoProducto: 'sano',
      motivo: 'Trajo cuatro sin abrir',
      montoAcreditado: '0.00',
      registradoPor: null,
      createdAt: '2026-12-18T12:00:00.000Z',
    },
  ],
} as unknown as VentaConDetalle

const productos = [
  { id: 'p1', nombre: 'Recarga de botellón de 20 L' },
  { id: 'p2', nombre: 'Paca de agua de 360 ml' },
] as unknown as Producto[]

const cuentas = [
  { id: 'caja-menor', nombre: 'Caja menor', tipo: 'caja_menor', activa: true, saldo: '500000.00' },
] as unknown as CuentaConSaldo[]

function pintar(
  venta: VentaDelListado = VENTA,
  cuentasVisibles: CuentaConSaldo[] = cuentas,
): void {
  render(<DevolverLaVenta venta={venta} productos={productos} cuentas={cuentasVisibles} />)
}

async function abrir(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: /Realizar devolución/i }))
  await screen.findByRole('combobox', { name: /Qué volvió/i })
}

/** El `FormData` que viajaría si alguien mandara el formulario ahora. */
function loQueViajaria(): FormData {
  const formulario = screen.getByRole('button', { name: /Registrar la devolución/i })
    .closest('form') as HTMLFormElement

  return new FormData(formulario)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(ventaParaDevolverAction).mockResolvedValue(DETALLE)
})

describe('el botón', () => {
  it('no pide la venta hasta que alguien lo toca', () => {
    pintar()

    expect(screen.getByRole('button', { name: /Realizar devolución/i })).toBeInTheDocument()
    expect(ventaParaDevolverAction).not.toHaveBeenCalled()
  })

  it('pide la venta que tiene ahora, cada vez que se abre', async () => {
    pintar()
    await abrir()

    expect(ventaParaDevolverAction).toHaveBeenCalledWith('v1')
  })
})

describe('qué se puede devolver', () => {
  it('ofrece las líneas con el nombre del producto y lo que queda por devolver', async () => {
    pintar()
    await abrir()

    const queVolvio = screen.getByRole('combobox', { name: /Qué volvió/i })

    /* De la línea de botellones volvieron 4 de 5: queda 1. */
    expect(
      within(queVolvio).getByRole('option', { name: /Recarga de botellón de 20 L.*1 de 5/i }),
    ).toBeInTheDocument()
    expect(
      within(queVolvio).getByRole('option', { name: /Paca de agua de 360 ml.*2 de 2/i }),
    ).toBeInTheDocument()
  })

  it('topea la cantidad en lo que queda de la línea elegida', async () => {
    pintar()
    await abrir()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Qué volvió/i }), 'l1')
    expect(screen.getByRole('spinbutton', { name: /Cuántas|Cuántos/i })).toHaveAttribute('max', '1')

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Qué volvió/i }), 'l2')
    expect(screen.getByRole('spinbutton', { name: /Cuántas|Cuántos/i })).toHaveAttribute('max', '2')
  })

  it('recorta la cantidad cuando se cambia a una línea con menos disponible', async () => {
    pintar()
    await abrir()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Qué volvió/i }), 'l2')
    const cuantas = screen.getByRole('spinbutton', { name: /Cuántas|Cuántos/i })
    await userEvent.clear(cuantas)
    await userEvent.type(cuantas, '2')

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Qué volvió/i }), 'l1')

    /* Sin el recorte, el formulario mandaría 2 sobre una línea que admite 1. */
    expect(loQueViajaria().get('cantidad')).toBe('1')
  })

  it('no ofrece una línea de la que ya volvió todo', async () => {
    vi.mocked(ventaParaDevolverAction).mockResolvedValue({
      ...DETALLE,
      devoluciones: [
        { ...DETALLE.devoluciones[0]!, cantidad: 5 },
        { ...DETALLE.devoluciones[0]!, id: 'd2', lineaId: 'l2', cantidad: 1 },
      ],
    })
    pintar()
    await abrir()

    const queVolvio = screen.getByRole('combobox', { name: /Qué volvió/i })
    expect(within(queVolvio).queryByRole('option', { name: /botellón/i })).not.toBeInTheDocument()
    expect(within(queVolvio).getByRole('option', { name: /Paca de agua/i })).toBeInTheDocument()
  })

  it('cuando ya volvió todo lo dice, y no muestra formulario', async () => {
    vi.mocked(ventaParaDevolverAction).mockResolvedValue({
      ...DETALLE,
      devoluciones: [
        { ...DETALLE.devoluciones[0]!, cantidad: 5 },
        { ...DETALLE.devoluciones[0]!, id: 'd2', lineaId: 'l2', cantidad: 2 },
      ],
    })
    pintar()
    await userEvent.click(screen.getByRole('button', { name: /Realizar devolución/i }))

    expect(await screen.findByText(/ya volvió todo/i)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Qué volvió/i })).not.toBeInTheDocument()
  })
})

describe('de dónde sale la plata — RN-GAS-22', () => {
  it('en una venta cobrada en el acto pide la cuenta', async () => {
    pintar()
    await abrir()

    expect(screen.getByRole('combobox', { name: /cuenta sale la plata/i })).toBeInTheDocument()
  })

  it('en una venta a crédito NO pide cuenta: nunca entró plata', async () => {
    const aCredito = { ...VENTA, medioDePago: 'credito' } as unknown as VentaDelListado
    vi.mocked(ventaParaDevolverAction).mockResolvedValue({
      ...DETALLE,
      medioDePago: 'credito',
    } as unknown as VentaConDetalle)

    pintar(aCredito)
    await abrir()

    expect(screen.queryByRole('combobox', { name: /cuenta sale la plata/i })).not.toBeInTheDocument()
    expect(screen.getByText(/baja la deuda/i)).toBeInTheDocument()
    /* Que no viaje `cuentaId` es lo que evita el 422 `CUENTA_SIN_PAGO`. */
    expect(loQueViajaria().has('cuentaId')).toBe(false)
  })

  it('sin cuentas a la vista dice por qué no se puede registrar', async () => {
    pintar(VENTA, [])
    await userEvent.click(screen.getByRole('button', { name: /Realizar devolución/i }))

    expect(await screen.findByText(/no ve ninguna cuenta activa/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Registrar la devolución/i })).not.toBeInTheDocument()
  })
})

describe('el botón de registrar', () => {
  it('arranca apagado y dice qué falta', async () => {
    pintar()
    await abrir()

    expect(screen.getByRole('button', { name: /Registrar la devolución/i })).toBeDisabled()
    expect(screen.getByText(/Falta/i)).toBeInTheDocument()
  })

  it('se prende cuando están el motivo y la cuenta', async () => {
    pintar()
    await abrir()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Qué volvió/i }), 'l1')
    await userEvent.type(
      screen.getByRole('textbox', { name: /Por qué se devuelve/i }),
      'El cliente trajo la paca sin abrir',
    )
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /cuenta sale la plata/i }),
      'caja-menor',
    )

    expect(screen.getByRole('button', { name: /Registrar la devolución/i })).toBeEnabled()
  })

  it('sigue apagado con un motivo demasiado corto', async () => {
    pintar()
    await abrir()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Qué volvió/i }), 'l1')
    await userEvent.type(screen.getByRole('textbox', { name: /Por qué se devuelve/i }), 'ya')
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /cuenta sale la plata/i }),
      'caja-menor',
    )

    expect(screen.getByRole('button', { name: /Registrar la devolución/i })).toBeDisabled()
  })
})

describe('lo que viaja', () => {
  it('lleva los cinco campos con el nombre que el Server Action lee', async () => {
    pintar()
    await abrir()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Qué volvió/i }), 'l2')
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /Cómo volvió/i }),
      'vencido',
    )
    await userEvent.type(
      screen.getByRole('textbox', { name: /Por qué se devuelve/i }),
      'Llegó vencido de fábrica',
    )
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /cuenta sale la plata/i }),
      'caja-menor',
    )

    const datos = loQueViajaria()
    expect(datos.get('lineaId')).toBe('l2')
    expect(datos.get('cantidad')).toBe('1')
    expect(datos.get('estadoProducto')).toBe('vencido')
    expect(datos.get('motivo')).toBe('Llegó vencido de fábrica')
    expect(datos.get('cuentaId')).toBe('caja-menor')
  })
})

describe('cuando la devolución quedó registrada', () => {
  /** Abre, elige la línea, escribe el motivo y la cuenta: listo para mandar. */
  async function abrirYLlenar(): Promise<void> {
    await abrir()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Qué volvió/i }), 'l1')
    await userEvent.type(
      screen.getByRole('textbox', { name: /Por qué se devuelve/i }),
      'El cliente trajo la paca sin abrir',
    )
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /cuenta sale la plata/i }),
      'caja-menor',
    )
  }

  it('cierra el modal', async () => {
    vi.mocked(registrarDevolucionAction).mockResolvedValue({ ok: 'Listo', token: 't-1' })
    pintar()
    await abrirYLlenar()

    await userEvent.click(screen.getByRole('button', { name: /Registrar la devolución/i }))

    /*
     * `waitFor` y no una aserción seca: cerrar un modal del PADRE es un efecto
     * externo —no un valor derivado— y un efecto corre después del commit.
     */
    await waitFor(() => {
      expect(screen.queryByRole('combobox', { name: /Qué volvió/i })).not.toBeInTheDocument()
    })
  })

  it('con un error se queda abierto, y conserva lo escrito', async () => {
    vi.mocked(registrarDevolucionAction).mockResolvedValue({
      error: 'Caja menor no tiene tanto',
    })
    pintar()
    await abrirYLlenar()

    await userEvent.click(screen.getByRole('button', { name: /Registrar la devolución/i }))

    expect(await screen.findByText('Caja menor no tiene tanto')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Qué volvió/i })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /Por qué se devuelve/i })).toHaveValue(
      'El cliente trajo la paca sin abrir',
    )
  })
})
