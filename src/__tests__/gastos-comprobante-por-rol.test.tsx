import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GastosPage from '@/app/(app)/modulos/gastos/page'
import type { CuentaConSaldo, MovimientoDeDinero } from '@/lib/api-types'

vi.mock('@/lib/api-server', () => ({
  getServerUser: vi.fn(),
  apiServerFetch: vi.fn(),
  apiServerFetchRaw: vi.fn(),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/app/(app)/modulos/gastos/actions', () => ({
  adjuntarComprobanteAction: vi.fn(),
  anularMovimientoAction: vi.fn(),
  anularTrasladoAction: vi.fn(),
  aprobarConteoDeCajaAction: vi.fn(),
  arquearAction: vi.fn(),
  rechazarConteoDeCajaAction: vi.fn(),
  cambiarEstadoDeCuentaAction: vi.fn(),
  crearCuentaBancariaAction: vi.fn(),
  registrarGastoAction: vi.fn(),
  registrarIngresoAction: vi.fn(),
  registrarSaldoInicialAction: vi.fn(),
  trasladarAction: vi.fn(),
}))

const { apiServerFetch, getServerUser } = await import('@/lib/api-server')

/**
 * Ver y adjuntar comprobantes en el libro, por rol — M17, tramo 2 (S4, S5, D3).
 *
 * «Ver comprobante» lo ve cualquiera que vea el libro: es un enlace al Route
 * Handler BFF. «Adjuntar comprobante» exige `gastos:crear` —el mismo permiso
 * que crear el egreso— y solo en egresos vigentes sin comprobante. El `contador`
 * nunca lo ve. Al `pos` `api/` ya le recorta el libro a la caja menor.
 */

const PERMISOS = {
  admin: [
    'conteos_de_caja:aprobar',
    'conteos_de_caja:crear',
    'conteos_de_caja:ver',
    'cuentas:crear',
    'cuentas:desactivar',
    'cuentas:editar',
    'cuentas:ver',
    'gastos:anular',
    'gastos:crear',
    'gastos:registrar',
    'gastos:trasladar',
    'gastos:ver',
  ],
  pos: ['conteos_de_caja:crear', 'conteos_de_caja:ver', 'cuentas:ver', 'gastos:crear', 'gastos:ver'],
  contador: ['conteos_de_caja:ver', 'cuentas:ver', 'gastos:ver'],
} as const

const MENOR: CuentaConSaldo = {
  id: 'c-menor',
  nombre: 'Caja menor',
  tipo: 'caja_menor',
  banco: null,
  numero: null,
  tipoDeCuentaBancaria: null,
  activa: true,
  createdAt: '2026-11-01T12:00:00.000Z',
  saldo: '300000.00',
}

const mov = (parcial: Partial<MovimientoDeDinero>): MovimientoDeDinero => ({
  id: 'm-1',
  cuentaId: MENOR.id,
  cuenta: MENOR.nombre,
  tipo: 'egreso',
  monto: '20000.00',
  efecto: '-20000.00',
  ocurridoEl: '2026-11-10',
  concepto: 'Bolsas de basura',
  tipoDeEgreso: 'otro',
  tipoDeIngreso: null,
  proveedor: null,
  beneficiario: null,
  numeroDeFactura: null,
  trasladoId: null,
  cuentaContraparteId: null,
  anulado: false,
  motivoAnulacion: null,
  tieneComprobante: false,
  createdAt: '2026-11-10T12:00:00.000Z',
  ...parcial,
})

const CON_COMPROBANTE = mov({ id: 'm-con', concepto: 'Recibo de la luz', tieneComprobante: true })
const SIN_COMPROBANTE = mov({ id: 'm-sin', concepto: 'Bolsas de basura' })
const ENTRADA = mov({
  id: 'm-entrada',
  tipo: 'traslado_entrada',
  efecto: '20000.00',
  concepto: 'Base de la semana',
  tipoDeEgreso: null,
  trasladoId: 'tr-1',
  cuentaContraparteId: 'c-mayor',
})
const ANULADO = mov({
  id: 'm-anulado',
  concepto: 'Cargado dos veces',
  anulado: true,
  motivoAnulacion: 'Estaba repetido en la caja',
  efecto: '0.00',
})

function comoRol(rol: keyof typeof PERMISOS) {
  vi.mocked(getServerUser).mockResolvedValue({
    id: 'u-1',
    name: 'Ana',
    email: 'ana@aquazaku.co',
    roles: [rol],
    permisos: [...PERMISOS[rol]],
  } as never)

  vi.mocked(apiServerFetch).mockImplementation((async (url: string) => {
    if (url.startsWith('/cuentas')) return [MENOR]
    if (url === '/gastos/movimientos?tipo=saldo_inicial') return []
    if (url.startsWith('/gastos/movimientos'))
      return [CON_COMPROBANTE, SIN_COMPROBANTE, ENTRADA, ANULADO]
    if (url === '/gastos/por-tipo') return []
    if (url === '/proveedores') return []
    if (url === '/conteos-de-caja') return []
    /*
     * La caja del día — RN-GAS-21. Devuelve ceros: lo que estos tests miran es
     * qué ve cada rol, no cuánto cerró. El cálculo vive en `api/`.
     */
    if (url === '/reportes/caja-del-dia') {
      return {
        dia: '2026-12-15',
        vendido: {
          total: '0.00',
          enEfectivo: '0.00',
          porTransferencia: '0.00',
          aCredito: '0.00',
        },
        entro: {
          total: '0.00',
          deVentasDelDia: '0.00',
          deAbonosDeCreditos: '0.00',
          porCuenta: [],
        },
        cuadra: true,
      }
    }
    throw new Error(`ruta no mockeada: ${url}`)
  }) as never)
}

afterEach(() => {
  vi.clearAllMocks()
})

const fila = (concepto: string) => screen.getByText(concepto).closest('tr') as HTMLElement

describe('ver comprobante', () => {
  it.each(['admin', 'pos', 'contador'] as const)(
    '%s ve el enlace al Route Handler en el movimiento que tiene comprobante',
    async (rol) => {
      comoRol(rol)

      render(await GastosPage())

      const enlaces = screen.getAllByRole('link', { name: 'Ver comprobante' })
      expect(enlaces).toHaveLength(1)
      expect(enlaces[0]).toHaveAttribute('href', '/modulos/gastos/comprobante/m-con')
      expect(within(fila('Recibo de la luz')).getByRole('link')).toBe(enlaces[0])
    },
  )
})

describe('adjuntar comprobante', () => {
  it('el contador ve el comprobante pero no puede adjuntar', async () => {
    comoRol('contador')

    render(await GastosPage())

    expect(screen.getByRole('link', { name: 'Ver comprobante' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Adjuntar comprobante' })).not.toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it.each(['admin', 'pos'] as const)(
    '%s puede adjuntar solo en el egreso vigente que no tiene comprobante',
    async (rol) => {
      comoRol(rol)

      render(await GastosPage())

      const botones = screen.getAllByRole('button', { name: 'Adjuntar comprobante' })
      expect(botones).toHaveLength(1)
      expect(within(fila('Bolsas de basura')).getByRole('button', { name: 'Adjuntar comprobante' })).toBe(
        botones[0],
      )
    },
  )
})
