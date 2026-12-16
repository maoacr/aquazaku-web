import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GastosPage from '@/app/(app)/modulos/gastos/page'
import type { ConteoDeCaja, CuentaConSaldo, MovimientoDeDinero } from '@/lib/api-types'
import { ApiError } from '@/lib/errors'

vi.mock('@/lib/api-server', () => ({
  getServerUser: vi.fn(),
  apiServerFetch: vi.fn(),
  apiServerFetchRaw: vi.fn(),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`)
  }),
}))
vi.mock('@/app/(app)/modulos/gastos/actions', () => ({
  adjuntarComprobanteAction: vi.fn(),
  anularMovimientoAction: vi.fn(),
  anularTrasladoAction: vi.fn(),
  aprobarConteoDeCajaAction: vi.fn(),
  contarLaCajaAction: vi.fn(),
  rechazarConteoDeCajaAction: vi.fn(),
  cambiarEstadoDeCuentaAction: vi.fn(),
  crearCuentaBancariaAction: vi.fn(),
  registrarGastoAction: vi.fn(),
  registrarIngresoAction: vi.fn(),
  registrarSaldoInicialAction: vi.fn(),
  trasladarAction: vi.fn(),
}))

const { apiServerFetch, getServerUser } = await import('@/lib/api-server')
const { redirect } = await import('next/navigation')

/**
 * Qué ve cada rol en Gastos — M17, tramo 2 (S5, D3).
 *
 * La pantalla decide por los PERMISOS que resuelve `api/` en `/auth/me`, no por
 * el nombre del rol: así no copia la matriz, y alguien con `admin` y `pos` ve
 * la unión (RN-ACC-01). Las cuentas que el `pos` ve las recorta `api/` (solo
 * la caja menor): acá se le dan ya recortadas, como llegan.
 *
 * Ocultar es cosmética (RN-ACC-02). La barrera es el 403 de `api/`.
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

const cuenta = (
  id: string,
  nombre: string,
  tipo: CuentaConSaldo['tipo'],
  saldo: string,
): CuentaConSaldo => ({
  id,
  nombre,
  tipo,
  banco: tipo === 'banco' ? 'Bancolombia' : null,
  numero: tipo === 'banco' ? '123' : null,
  tipoDeCuentaBancaria: tipo === 'banco' ? 'ahorros' : null,
  activa: true,
  createdAt: '2026-11-01T12:00:00.000Z',
  saldo,
})

const MAYOR = cuenta('c-mayor', 'Caja mayor', 'caja_mayor', '700000.00')
const MENOR = cuenta('c-menor', 'Caja menor', 'caja_menor', '300000.00')
const BANCO = cuenta('c-banco', 'Bancolombia ahorros', 'banco', '0.00')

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
  createdAt: '2026-11-10T12:00:00.000Z',
  ...parcial,
})

const ENTRADA = mov({
  id: 'm-entrada',
  tipo: 'traslado_entrada',
  monto: '300000.00',
  efecto: '300000.00',
  concepto: 'Base de la semana',
  tipoDeEgreso: null,
  trasladoId: 'tr-1',
  cuentaContraparteId: MAYOR.id,
})

/** Un conteo de la caja menor con faltante, esperando al admin (D4). */
const PENDIENTE: ConteoDeCaja = {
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
}

function comoRol(rol: keyof typeof PERMISOS, cuentas: CuentaConSaldo[]) {
  vi.mocked(getServerUser).mockResolvedValue({
    id: 'u-1',
    name: 'Ana',
    email: 'ana@aquazaku.co',
    roles: [rol],
    permisos: [...PERMISOS[rol]],
  } as never)

  vi.mocked(apiServerFetch).mockImplementation((async (url: string) => {
    if (url.startsWith('/cuentas')) return cuentas
    if (url === '/gastos/movimientos?tipo=saldo_inicial') return []
    if (url.startsWith('/gastos/movimientos')) return [mov({}), ENTRADA]
    if (url === '/gastos/por-tipo') return [{ tipoDeEgreso: 'otro', total: '20000.00', cuantos: 1 }]
    if (url === '/proveedores') return []
    if (url === '/conteos-de-caja') return [PENDIENTE]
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

const boton = (nombre: RegExp | string) => screen.queryByRole('button', { name: nombre })
const titulo = (nombre: RegExp) => screen.queryByRole('heading', { name: nombre })

describe('admin', () => {
  it('ve todo: pagar, trasladar, anular, ingresos, saldo inicial y cuentas', async () => {
    comoRol('admin', [MAYOR, MENOR, BANCO])

    render(await GastosPage())

    expect(boton(/Registrar pago/)).toBeInTheDocument()
    expect(boton(/^Trasladar/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Anular' })).toHaveLength(2)
    expect(titulo(/Registrar un ingreso/)).toBeInTheDocument()
    expect(titulo(/La plata que ya había/)).toBeInTheDocument()
    expect(titulo(/Cargar una cuenta bancaria/)).toBeInTheDocument()
    expect(boton(/Dar de baja/)).toBeInTheDocument()
    expect(screen.getByText('Traslado desde Caja mayor')).toBeInTheDocument()
  })

  it('arquea y resuelve los conteos de caja pendientes', async () => {
    comoRol('admin', [MAYOR, MENOR, BANCO])

    render(await GastosPage())

    expect(boton(/Contar la caja/)).toBeInTheDocument()
    expect(titulo(/Conteos de caja/)).toBeInTheDocument()
    expect(screen.getByText('Paula Caja')).toBeInTheDocument()
    expect(boton('Aprobar')).toBeInTheDocument()
    expect(boton('Rechazar')).toBeInTheDocument()
  })
})

describe('pos', () => {
  it('solo la caja menor: su saldo, su libro, el por-tipo y registrar un pago', async () => {
    comoRol('pos', [MENOR])

    render(await GastosPage())

    expect(boton(/Registrar pago/)).toBeInTheDocument()
    expect(titulo(/En qué se fue la plata/)).toBeInTheDocument()
    expect(screen.getByText('Bolsas de basura')).toBeInTheDocument()

    expect(boton(/^Trasladar/)).not.toBeInTheDocument()
    expect(boton('Anular')).not.toBeInTheDocument()
    expect(titulo(/Registrar un ingreso/)).not.toBeInTheDocument()
    expect(titulo(/La plata que ya había/)).not.toBeInTheDocument()
    expect(titulo(/Cargar una cuenta bancaria/)).not.toBeInTheDocument()
    expect(screen.queryByText(/cuentas? bancarias?$/)).not.toBeInTheDocument()
  })

  it('el traslado que recibió su caja no nombra la caja mayor que no ve', async () => {
    comoRol('pos', [MENOR])

    render(await GastosPage())

    expect(screen.getByText('Traslado desde otra cuenta')).toBeInTheDocument()
  })

  it('arquea su caja menor y ve sus conteos, pero no los aprueba', async () => {
    comoRol('pos', [MENOR])

    render(await GastosPage())

    expect(boton(/Contar la caja/)).toBeInTheDocument()
    expect(titulo(/Conteos de caja/)).toBeInTheDocument()
    expect(screen.getByText('Paula Caja')).toBeInTheDocument()
    expect(boton('Aprobar')).not.toBeInTheDocument()
    expect(boton('Rechazar')).not.toBeInTheDocument()
  })
})

describe('contador', () => {
  it('lee todo y no tiene ni un control de escritura', async () => {
    comoRol('contador', [MAYOR, MENOR, BANCO])

    render(await GastosPage())

    expect(titulo(/En qué se fue la plata/)).toBeInTheDocument()
    expect(screen.getByText('Bolsas de basura')).toBeInTheDocument()
    expect(screen.getAllByText('Bancolombia ahorros').length).toBeGreaterThan(0)
    expect(titulo(/Conteos de caja/)).toBeInTheDocument()
    expect(screen.getByText('Paula Caja')).toBeInTheDocument()

    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(document.querySelectorAll('form')).toHaveLength(0)
  })
})

describe('sin sesión o sin permiso', () => {
  it('sin sesión va a /login', async () => {
    vi.mocked(getServerUser).mockResolvedValue(null)
    vi.mocked(apiServerFetch).mockResolvedValue([] as never)

    await expect(GastosPage()).rejects.toThrow('redirect:/login')
    expect(redirect).toHaveBeenCalledWith('/login')
  })

  /* El `seller` no tiene nada de M17: el 403 de `api/` llega al error boundary. */
  it('el seller recibe el 403 de `api/`, como las demás pantallas sin acceso', async () => {
    vi.mocked(getServerUser).mockResolvedValue({
      id: 'u-2',
      name: 'Beto',
      email: 'beto@aquazaku.co',
      roles: ['seller'],
      permisos: ['clientes:ver'],
    } as never)
    vi.mocked(apiServerFetch).mockRejectedValue(new ApiError(403, '', { path: '/cuentas' }))

    await expect(GastosPage()).rejects.toMatchObject({ status: 403 })
  })
})
