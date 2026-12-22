import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TablaDeExtracto } from '@/components/reportes/extracto'
import { TablaMensual } from '@/components/reportes/mensual'
import type { Extracto, Mes, MovimientoDePlata } from '@/lib/api-types'

/**
 * Los montos de Reportes se leen con separador de miles.
 *
 * ── Por qué hace falta fijarlo ──────────────────────────────────────────────
 *
 * Esta pantalla pintaba los montos crudos, como vienen de `api/`: `$10564500.00`
 * para diez millones y medio. Nueve dígitos sin un punto no se leen, se cuentan
 * con el dedo, y dos montos de distinta magnitud se ven casi iguales. El resto
 * del sistema —el tablero, la caja del día— ya usaba `pesos()`.
 *
 * Sin decimales, que es la regla de `lib/plata.ts`: en Colombia el centavo no
 * circula. El CSV sigue llevando el número exacto, con sus dos decimales, que
 * es lo que una hoja de cálculo necesita.
 *
 * ── El espacio del `$` es un NBSP, y acá va uno común ──────────────────────
 *
 * `Intl` separa el `$` del número con U+00A0: el `textContent` renderizado da
 * `36,160,49,…`. Pero Testing Library normaliza el texto del elemento antes de
 * comparar —y no normaliza el matcher—, así que lo que llega a la comparación
 * es un espacio común. Escribir el NBSP acá hace fallar la aserción, y el
 * mensaje de error muestra las dos cadenas idénticas porque el carácter que
 * las separa es invisible.
 */

const movimiento = (extra: Partial<MovimientoDePlata> = {}): MovimientoDePlata => ({
  fecha: '2026-12-15',
  tipo: 'venta',
  contraparte: 'Panadería del Centro',
  monto: '10564500.00',
  signo: 1,
  medioDePago: 'efectivo',
  medioDePagoDeOrigen: null,
  bases: ['devengo', 'caja'],
  renglonDeDevengo: 'ingresos',
  documentoId: 'abc-123',
  detalle: null,
  ...extra,
})

const extracto = (movimientos: MovimientoDePlata[]): Extracto => ({
  desde: '2026-12-01',
  hasta: '2026-12-31',
  movimientos,
  totales: {
    devengado: {
      ingresos: '0.00',
      egresos: '0.00',
      resultado: '0.00',
      aCredito: '0.00',
      devoluciones: '0.00',
    },
    caja: {
      entradas: '0.00',
      salidas: '0.00',
      neto: '0.00',
      porMedioDePago: { efectivo: '0.00', transferencia: '0.00' },
    },
  },
})

describe('la tabla del extracto', () => {
  it('escribe el monto con separador de miles', () => {
    render(<TablaDeExtracto extracto={extracto([movimiento()])} />)

    expect(screen.getByText('$ 10.564.500')).toBeInTheDocument()
  })

  /*
   * La compra sale con el menos tipográfico (U+2212) y no con el guion ASCII:
   * el guion va en el CSV, que es donde una hoja de cálculo lo lee como número
   * negativo. Formatear no puede comerse esa distinción.
   */
  it('la salida conserva el menos tipográfico delante del monto formateado', () => {
    render(
      <TablaDeExtracto
        extracto={extracto([movimiento({ tipo: 'compra', signo: -1, monto: '2880000.00' })])}
      />,
    )

    expect(screen.getByText('−$ 2.880.000')).toBeInTheDocument()
  })
})

describe('la tabla del resumen mensual', () => {
  const mes = (sobrescribe: Partial<Mes> = {}): Mes => ({
    mes: '2026-11',
    totales: {
      devengado: {
        ingresos: '1200000.00',
        egresos: '0.00',
        resultado: '1200000.00',
        aCredito: '0.00',
        devoluciones: '0.00',
      },
      caja: {
        entradas: '950000.00',
        salidas: '0.00',
        neto: '950000.00',
        porMedioDePago: { efectivo: '950000.00', transferencia: '0.00' },
      },
    },
    porTipo: {
      venta: '1200000.00',
      recargo: '0.00',
      cobro: '340000.00',
      devolucion: '0.00',
      compra: '0.00',
    },
    ...sobrescribe,
  })

  it('escribe el neto de caja y el desglose por tipo con separador', () => {
    render(<TablaMensual meses={[mes()]} />)

    expect(screen.getByText('$ 950.000')).toBeInTheDocument()
    expect(screen.getByText('$ 1.200.000')).toBeInTheDocument()
    expect(screen.getByText('$ 340.000')).toBeInTheDocument()
  })
})
