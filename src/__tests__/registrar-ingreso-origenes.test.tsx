import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RegistrarIngreso } from '@/components/gastos/otras-entradas'
import { ETIQUETA_DE_INGRESO, TIPOS_DE_INGRESO, TIPOS_DE_INGRESO_A_MANO } from '@/lib/gastos'
import type { CuentaConSaldo } from '@/lib/api-types'

vi.mock('@/app/(app)/modulos/gastos/actions', () => ({
  registrarIngresoAction: vi.fn(),
}))

/**
 * Qué orígenes se pueden elegir al registrar un ingreso — RN-GAS-21.
 *
 * ── El recaudo de ventas ya no se elige ─────────────────────────────────────
 *
 * El tipo quedó de cuando el recaudo era un acto posterior que alguien
 * registraba acá. Desde el 15-dic-2026 lo escribe la venta sola, así que
 * elegirlo a mano cuenta la misma plata dos veces: en el saldo de la cuenta y
 * en «de ventas del día» del cierre de caja.
 *
 * Pero el tipo NO desaparece: las filas viejas lo usan y el libro las tiene que
 * mostrar con su nombre. Por eso hay dos listas, y este archivo vigila que no
 * se confundan.
 */

const cuentas: CuentaConSaldo[] = [
  {
    id: 'c-caja',
    nombre: 'Caja menor',
    tipo: 'caja_menor',
    banco: null,
    numero: null,
    tipoDeCuentaBancaria: null,
    activa: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    saldo: '100000.00',
  },
]

describe('los orígenes que ofrece el formulario', () => {
  it('no ofrece el recaudo de ventas', () => {
    render(<RegistrarIngreso cuentas={cuentas} hoy="2026-12-18" />)

    expect(screen.queryByRole('option', { name: 'Recaudo de ventas' })).not.toBeInTheDocument()
  })

  it('sigue ofreciendo los otros cuatro', () => {
    render(<RegistrarIngreso cuentas={cuentas} hoy="2026-12-18" />)

    for (const tipo of TIPOS_DE_INGRESO_A_MANO) {
      expect(screen.getByRole('option', { name: ETIQUETA_DE_INGRESO[tipo] })).toBeInTheDocument()
    }
  })

  /*
   * El espejo del enum de `api/` sigue teniendo los cinco. Si alguien «limpia»
   * el recaudo de ahí, el libro deja de saber cómo se llama un movimiento viejo
   * y la venta no puede escribir el suyo.
   */
  it('el espejo del enum conserva los cinco, con el recaudo entre ellos', () => {
    expect(TIPOS_DE_INGRESO).toContain('recaudo_de_ventas')
    expect(TIPOS_DE_INGRESO_A_MANO).not.toContain('recaudo_de_ventas')
    expect(ETIQUETA_DE_INGRESO.recaudo_de_ventas).toBe('Recaudo de ventas')
  })
})
