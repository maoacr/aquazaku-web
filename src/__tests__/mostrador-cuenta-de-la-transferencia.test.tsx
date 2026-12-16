import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { RegistrarAbono } from '@/components/ventas/abonos'
import { Mostrador } from '@/components/ventas/mostrador'
import type { CuentaConSaldo, Producto, ResumenDeStock } from '@/lib/api-types'

vi.mock('@/app/(app)/modulos/ventas/actions', () => ({
  registrarVentaAction: vi.fn(),
  corregirVentaAction: vi.fn(),
  registrarCobroAction: vi.fn(),
}))

/**
 * A qué cuenta entró la plata — RN-GAS-10, del lado de la pantalla.
 *
 * ── Por qué el desplegable aparece y desaparece ─────────────────────────────
 *
 * Con efectivo la cuenta la decide `api/`: entra a la caja menor activa y no se
 * pregunta. Con crédito no se escribe nada en el libro, porque la plata todavía
 * no llegó. Solo la transferencia necesita que alguien diga dónde entró.
 *
 * Mostrar el campo siempre obligaría a quien atiende a leer y descartar una
 * pregunta que no aplica en los dos casos más frecuentes del mostrador. Por eso
 * aparece exactamente cuando el medio es transferencia.
 *
 * ── Y por qué NO se filtran las cuentas por saldo ───────────────────────────
 *
 * La compra a proveedor (RN-GAS-11) solo ofrece cuentas con saldo positivo,
 * porque de ahí SALE la plata y `api/` rechaza dejar una cuenta en negativo.
 * Acá la plata ENTRA: `registrarRecaudo` no chequea saldo justamente por eso, y
 * filtrar escondería la cuenta recién abierta, que es a la que más transferencias
 * llegan.
 */

const botellon: Producto = {
  id: 'p-1',
  codigo: 'BOT_20L',
  nombre: 'Recarga de botellón de 20 L',
  presentacion: 'botellon',
  precioResidencial: '10000.00',
  precioComercial: '9000.00',
  precioMinimo: '8000.00',
  activo: true,
} as Producto

const stock: ResumenDeStock[] = [{ productoId: 'p-1', vendible: 100 } as ResumenDeStock]

const BANCO: CuentaConSaldo = {
  id: '3f1b0c7e-2a4d-4b8e-9c1f-5d6a7b8c9d0e',
  nombre: 'Bancolombia ahorros',
  tipo: 'banco',
  activa: true,
  saldo: '0.00',
} as CuentaConSaldo

const CAJA_MENOR: CuentaConSaldo = {
  id: '7a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d',
  nombre: 'Caja menor',
  tipo: 'caja_menor',
  activa: true,
  saldo: '120000.00',
} as CuentaConSaldo

const CERRADA: CuentaConSaldo = {
  id: '9d8c7b6a-5f4e-4d3c-2b1a-0f9e8d7c6b5a',
  nombre: 'Davivienda vieja',
  tipo: 'banco',
  activa: false,
  saldo: '0.00',
} as CuentaConSaldo

const montarMostrador = (cuentas: CuentaConSaldo[] = [BANCO, CAJA_MENOR]) => {
  render(<Mostrador productos={[botellon]} stock={stock} cuentas={cuentas} />)
  return {
    usuario: userEvent.setup(),
    comoPaga: () => screen.getByRole('combobox', { name: /Cómo paga/i }),
    cuenta: () => screen.queryByRole('combobox', { name: /A qué cuenta entró/i }),
    /*
     * Los avisos de «qué falta» viven en una sección que solo existe con el
     * carrito cargado: con el carrito vacío el botón ya está apagado por una
     * razón mejor, y repetir todos los faltantes antes de que haya algo que
     * cobrar sería ruido. Por eso el camino real agrega un ítem primero.
     */
    agregarUno: () => screen.getByRole('button', { name: /Agregar uno de Recarga/i }),
  }
}

describe('el desplegable de la cuenta en el mostrador', () => {
  it('no aparece con efectivo, que es como abre la pantalla', () => {
    const { cuenta } = montarMostrador()

    expect(cuenta()).toBeNull()
  })

  it('aparece al elegir transferencia', async () => {
    const { usuario, comoPaga, cuenta } = montarMostrador()

    await usuario.selectOptions(comoPaga(), 'transferencia')

    expect(cuenta()).not.toBeNull()
  })

  it('vuelve a desaparecer al pasar a crédito', async () => {
    const { usuario, comoPaga, cuenta } = montarMostrador()

    await usuario.selectOptions(comoPaga(), 'transferencia')
    await usuario.selectOptions(comoPaga(), 'credito')

    expect(cuenta()).toBeNull()
  })

  it('ofrece las cuentas activas sin mirarles el saldo', async () => {
    const { usuario, comoPaga, cuenta } = montarMostrador([BANCO, CAJA_MENOR, CERRADA])

    await usuario.selectOptions(comoPaga(), 'transferencia')

    const nombres = Array.from(cuenta()!.querySelectorAll('option')).map((o) => o.textContent)
    expect(nombres).toContain('Bancolombia ahorros')
    expect(nombres).toContain('Caja menor')
    expect(nombres).not.toContain('Davivienda vieja')
  })
})

/**
 * ── Un botón apagado tiene que decir qué lo apaga ───────────────────────────
 *
 * Es el patrón que ya usan el crédito sin cliente y la corrección sin motivo.
 * Sin el aviso, el botón se dibuja gris y no hay forma de distinguir «le falta
 * algo» de «esto está roto».
 */
describe('cuando falta elegir la cuenta', () => {
  it('lo dice en pantalla', async () => {
    const { usuario, comoPaga, agregarUno } = montarMostrador()

    await usuario.click(agregarUno())
    await usuario.selectOptions(comoPaga(), 'transferencia')

    expect(screen.getByText(/a qué cuenta entró la plata/i)).toBeInTheDocument()
  })

  it('deja de decirlo cuando se elige una', async () => {
    const { usuario, comoPaga, cuenta, agregarUno } = montarMostrador()

    await usuario.click(agregarUno())
    await usuario.selectOptions(comoPaga(), 'transferencia')
    await usuario.selectOptions(cuenta()!, BANCO.id)

    expect(screen.queryByText(/a qué cuenta entró la plata/i)).toBeNull()
  })
})

/**
 * Sin cuentas a la vista no se puede cobrar por transferencia, y la pantalla lo
 * dice en vez de ofrecer un desplegable vacío. Pasa con un rol que no ve las
 * cuentas: `siPuedeVerlo` se traga el 403 y la lista llega vacía.
 */
describe('cuando no hay ninguna cuenta a la vista', () => {
  it('lo explica en vez de mostrar un desplegable vacío', async () => {
    const { usuario, comoPaga, cuenta } = montarMostrador([])

    await usuario.selectOptions(comoPaga(), 'transferencia')

    expect(cuenta()).toBeNull()
    expect(screen.getByText(/no ve ninguna cuenta/i)).toBeInTheDocument()
  })
})

/**
 * El abono de un crédito es la otra punta de la misma regla: ahí la plata SÍ
 * llega, y `POST /cobros` escribe su propio ingreso en el libro.
 */
describe('el abono de un crédito', () => {
  const montarAbono = () => {
    render(
      <RegistrarAbono
        cliente={{ id: 'c-1', nombre: 'Panadería La Espiga' }}
        deuda="80000.00"
        cuentas={[BANCO, CAJA_MENOR]}
      />,
    )
    return { usuario: userEvent.setup() }
  }

  it('pregunta la cuenta solo cuando se abona por transferencia', async () => {
    const { usuario } = montarAbono()

    await usuario.click(screen.getByRole('button', { name: /Registrar un abono/i }))

    /* En el abono la etiqueta es «Medio de pago»; el mostrador dice «Cómo paga». */
    const comoPaga = screen.getByRole('combobox', { name: /Medio de pago/i })
    expect(screen.queryByRole('combobox', { name: /A qué cuenta entró/i })).toBeNull()

    await usuario.selectOptions(comoPaga, 'transferencia')
    expect(screen.getByRole('combobox', { name: /A qué cuenta entró/i })).toBeInTheDocument()
  })
})
