import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Totales } from '@/components/reportes/extracto'
import type { Extracto } from '@/lib/api-types'

/**
 * Los totales del extracto — RN-CON-03, RN-GAS-21, del lado de la pantalla.
 *
 * ── Qué se prueba acá ───────────────────────────────────────────────────────
 *
 * Que cada cifra salga de la base que le corresponde. El cálculo vive en
 * `api/` y tiene sus propias pruebas; lo que puede romperse de este lado es el
 * CABLEADO: qué campo alimenta cada tarjeta. Es justo lo que estaba mal — las
 * dos bases llegaban mezcladas en un solo `neto`, y la venta a crédito contaba
 * como plata entrada el día que se facturó y otra vez el día que se cobró.
 *
 * Los nueve montos del fixture son distintos entre sí a propósito: con dos
 * iguales, una aserción por texto no puede decir cuál de los dos encontró.
 *
 * Las aserciones miran el número con su separador de miles y no la cadena
 * completa: el `$` de `Intl` viene seguido de un NBSP, y `toHaveTextContent`
 * normaliza el texto de una forma y `getByText` de otra.
 */

const extracto: Extracto = {
  desde: '2026-12-01',
  hasta: '2026-12-31',
  movimientos: [],
  totales: {
    /* Se facturó 120.000, de los cuales 100.000 quedaron a crédito. */
    devengado: {
      ingresos: '120000.00',
      egresos: '35000.00',
      resultado: '85000.00',
      aCredito: '100000.00',
      /* 8.000 devueltos, ya restados de los 120.000 facturados — RN-CON-11. */
      devoluciones: '8000.00',
    },
    /* Entraron 22.000: los 20.000 de contado más un abono viejo de 2.000. */
    caja: {
      entradas: '22000.00',
      salidas: '18000.00',
      neto: '4000.00',
      porMedioDePago: { efectivo: '15000.00', transferencia: '7000.00' },
    },
  },
}

/** La tarjeta o el renglón que lleva ese título, con su cifra adentro. */
const bloqueDe = (titulo: string) => screen.getByText(titulo).parentElement

describe('las dos bases se muestran aparte', () => {
  it('lo facturado y la plata que se movió son dos juegos de totales', () => {
    render(<Totales extracto={extracto} />)

    expect(screen.getByText('Lo facturado en el período')).toBeInTheDocument()
    expect(screen.getByText('La plata que se movió')).toBeInTheDocument()

    expect(bloqueDe('Se facturó')).toHaveTextContent('120.000')
    expect(bloqueDe('Entró')).toHaveTextContent('22.000')
  })

  /*
   * El caso que el defecto no podía pasar: con un solo acumulador, «Entró»
   * mostraba los 120.000 facturados —crédito incluido— y después el cobro los
   * volvía a sumar.
   */
  it('la venta a crédito no entra como plata que entró', () => {
    render(<Totales extracto={extracto} />)

    expect(bloqueDe('Entró')).not.toHaveTextContent('120.000')
    expect(bloqueDe('Neto de caja')).toHaveTextContent('4.000')
  })

  it('lo que falta cobrar sale de lo facturado, y no de los medios de entrada', () => {
    render(<Totales extracto={extracto} />)

    expect(bloqueDe('Falta cobrar de lo facturado')).toHaveTextContent('100.000')
    expect(bloqueDe('Efectivo')).toHaveTextContent('15.000')
    expect(bloqueDe('Transferencia')).toHaveTextContent('7.000')
    // El crédito no es una forma de que entre plata: ya no está entre los medios.
    expect(screen.queryByText('Crédito')).not.toBeInTheDocument()
  })

  /*
   * El aviso rojo de «las entradas no cuadran» comparaba dos cifras calculadas
   * sobre el mismo conjunto de filas, así que nunca pudo encenderse. Un guardia
   * que no puede fallar ocupa el lugar del que sí haría falta — RN-CON-03.
   */
  /*
   * ── El total más chico dice por qué — RN-CON-11 ───────────────────────────
   *
   * «Se facturó» viene neto de devoluciones, así que no coincide con la suma
   * de las ventas de la tabla. Sin la nota, esa diferencia se lee como un error
   * del reporte.
   */
  it('lo facturado explica cuánto se devolvió', () => {
    render(<Totales extracto={extracto} />)

    expect(bloqueDe('Se facturó')).toHaveTextContent('neto de $ 8.000 devueltos')
  })

  it('sin devoluciones, la tarjeta no inventa una nota', () => {
    const sinDevoluciones = {
      ...extracto,
      totales: {
        ...extracto.totales,
        devengado: { ...extracto.totales.devengado, devoluciones: '0.00' },
      },
    }

    render(<Totales extracto={sinDevoluciones} />)

    expect(screen.queryByText(/devueltos/)).not.toBeInTheDocument()
  })

  it('lo causado dice de qué está hecho', () => {
    render(<Totales extracto={extracto} />)

    expect(bloqueDe('Se causó')).toHaveTextContent('compras a proveedores')
  })

  it('no queda ningún aviso de descuadre que no pueda encenderse', () => {
    render(<Totales extracto={extracto} />)

    expect(screen.queryByText(/no cuadran/i)).not.toBeInTheDocument()
  })
})
