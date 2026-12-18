import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CajaDelDia } from '@/components/gastos/caja-del-dia'
import type { CajaDelDia as DatosDeLaCaja } from '@/lib/api-types'

/**
 * La caja del día — RN-GAS-21, del lado de la pantalla.
 *
 * Lo que se prueba es que los dos lados se vean como dos cosas distintas y que
 * el descuadre se explique. El cálculo vive en `api/`: acá no se recalcula
 * nada, porque un total que la pantalla suma por su cuenta es un segundo número
 * que puede divergir del que manda.
 */

const base: DatosDeLaCaja = {
  dia: '2026-12-15',
  vendido: {
    total: '75000.00',
    enEfectivo: '10000.00',
    porTransferencia: '25000.00',
    aCredito: '40000.00',
  },
  entro: {
    /*
     * 35.000 de ventas de hoy + 7.000 de un abono. Los tres números son
     * distintos a propósito: con el total igual a una de sus partes, una
     * aserción por texto no puede distinguir cuál encontró.
     */
    total: '42000.00',
    deVentasDelDia: '35000.00',
    deAbonosDeCreditos: '7000.00',
    porCuenta: [
      {
        cuentaId: 'c-banco',
        nombre: 'Bancolombia ahorros',
        tipo: 'banco',
        monto: '25000.00',
      },
      { cuentaId: 'c-caja', nombre: 'Caja menor', tipo: 'caja_menor', monto: '10000.00' },
    ],
  },
  cuadra: true,
}

describe('los dos lados del cierre', () => {
  it('muestra lo vendido y lo que entró como números distintos', () => {
    render(<CajaDelDia caja={base} />)

    expect(screen.getByText('Vendido')).toBeInTheDocument()
    expect(screen.getByText('Entró')).toBeInTheDocument()
    expect(screen.getByText(/75\.000/)).toBeInTheDocument()
    expect(screen.getByText(/42\.000/)).toBeInTheDocument()
  })

  /*
   * El crédito es el número que EXPLICA la brecha entre los dos totales. Sin él
   * quedan dos cifras distintas y nada en el medio que las concilie.
   */
  it('muestra el crédito, que es lo que explica la diferencia', () => {
    render(<CajaDelDia caja={base} />)

    expect(screen.getByText('A crédito')).toBeInTheDocument()
    expect(screen.getByText(/40\.000/)).toBeInTheDocument()
  })

  it('desglosa a qué cuenta entró cada peso', () => {
    render(<CajaDelDia caja={base} />)

    expect(screen.getByText('Bancolombia ahorros')).toBeInTheDocument()
    expect(screen.getByText('Caja menor')).toBeInTheDocument()
  })

  it('separa lo que vino de ventas de hoy de lo que vino de abonos', () => {
    render(<CajaDelDia caja={base} />)

    expect(screen.getByText('De ventas de hoy')).toBeInTheDocument()
    expect(screen.getByText('De abonos de créditos')).toBeInTheDocument()
  })
})

/**
 * ── El descuadre va con lo que significa ────────────────────────────────────
 *
 * «No cuadra» a secas es una nota al pie. Lo que importa es que hay una venta
 * cobrada sin movimiento y que el saldo de esa cuenta está mostrando de menos.
 */
describe('cuando no cuadra', () => {
  it('explica qué pasó y qué consecuencia tiene', () => {
    render(<CajaDelDia caja={{ ...base, cuadra: false }} />)

    expect(screen.getByText(/no dejó movimiento en el libro/i)).toBeInTheDocument()
    expect(screen.getByText(/menos plata de la que hay/i)).toBeInTheDocument()
  })

  it('aclara que en días viejos es lo normal, para no mandar a buscar un error que no existe', () => {
    render(<CajaDelDia caja={{ ...base, cuadra: false }} />)

    expect(screen.getByText(/anteriores al 15 de diciembre de 2026/i)).toBeInTheDocument()
  })

  it('no dice nada cuando cuadra', () => {
    render(<CajaDelDia caja={base} />)

    expect(screen.queryByText(/no dejó movimiento en el libro/i)).toBeNull()
  })
})

/**
 * ── Un día sin movimiento sigue mostrando la estructura ─────────────────────
 *
 * La primera versión reemplazaba las dos columnas por una frase, con el
 * argumento de que seis ceros alineados son ruido. El argumento era malo: la
 * primera vez que alguien abre la tarjeta en un día tranquilo —que es el caso
 * más probable, porque se abre al cerrar la caja antes de vender— no puede
 * saber qué contesta. Esconder la estructura ahorra ruido y cuesta entender,
 * y entender se paga una sola vez.
 *
 * Ahora las columnas se dibujan siempre y la frase queda como una línea más.
 */
describe('un día sin movimiento', () => {
  const vacia = (): DatosDeLaCaja => {
    const sinNada: DatosDeLaCaja = {
      dia: '2026-12-15',
      vendido: { total: '0.00', enEfectivo: '0.00', porTransferencia: '0.00', aCredito: '0.00' },
      entro: {
        total: '0.00',
        deVentasDelDia: '0.00',
        deAbonosDeCreditos: '0.00',
        porCuenta: [],
      },
      cuadra: true,
    }
    return sinNada
  }

  /*
   * `toBeVisible` y no `toBeInTheDocument`: `getByText` encuentra elementos
   * ocultos, así que la versión con `toBeInTheDocument` pasaba igual poniéndole
   * `hidden` a la grilla. Lo delató la ablación — un test que no distingue
   * «está» de «se ve» no sirve para un cambio que es justamente sobre eso.
   */
  it('sigue mostrando las dos columnas, con sus ceros', () => {
    render(<CajaDelDia caja={vacia()} />)

    expect(screen.getByText('Vendido')).toBeVisible()
    expect(screen.getByText('Entró')).toBeVisible()
    expect(screen.getByText('A crédito')).toBeVisible()
  })

  it('y lo dice, además de mostrarlas', () => {
    render(<CajaDelDia caja={vacia()} />)

    expect(screen.getByText(/todavía no hay ventas/i)).toBeInTheDocument()
  })

  /*
   * El desglose por cuenta SÍ desaparece, y eso no cambia: ahí no hay ceros que
   * mostrar, simplemente no hay cuentas que listar.
   */
  it('omite el desglose por cuenta, que no tiene nada que listar', () => {
    render(<CajaDelDia caja={vacia()} />)

    expect(screen.queryByText('A qué cuenta entró')).toBeNull()
  })
})
