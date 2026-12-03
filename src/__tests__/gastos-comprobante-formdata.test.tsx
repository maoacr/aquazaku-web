import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { CampoDeComprobante, datosDelFormulario } from '@/components/gastos/comprobante'

/*
 * El archivo elegido llega al FormData que se despacha al Server Action.
 *
 * jsdom arma `new FormData(form)` con el `<input type="file">` vacío aunque el
 * campo tenga un archivo; `datosDelFormulario` lo pone a mano. Sin esto, el
 * comprobante no viajaría en ningún test y nadie se enteraría.
 */
describe('datosDelFormulario', () => {
  it('incluye el archivo elegido en el campo del comprobante', async () => {
    render(
      <form>
        <input name="movimientoId" defaultValue="mov-1" />
        <CampoDeComprobante opcional />
      </form>,
    )
    const campo = screen.getByLabelText(/Comprobante/) as HTMLInputElement
    const archivo = new File(['%PDF-1.4'], 'luz.pdf', { type: 'application/pdf' })

    await userEvent.upload(campo, archivo)
    const datos = datosDelFormulario(campo.form as HTMLFormElement)

    expect(datos.get('movimientoId')).toBe('mov-1')
    expect((datos.get('comprobante') as File).name).toBe('luz.pdf')
  })
})
