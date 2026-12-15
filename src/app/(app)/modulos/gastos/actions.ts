'use server'

import { revalidatePath } from 'next/cache'
import {
  esArchivoElegido,
  problemaDelComprobante,
} from '@/components/gastos/comprobante-reglas'
import { apiServerFetchRaw } from '@/lib/api-server'
import type { CoincidenciaDeFactura } from '@/lib/api-types'
import { type EstadoDeFormulario, exito } from '@/lib/formulario'
import { pesos } from '@/lib/plata'

/**
 * Gastos y tesorería — M17.
 *
 * Todo pasa por `apiServerFetchRaw`: el browser nunca le habla a `api/`
 * (ADR-0002), así que estas acciones corren en el servidor y reenvían la cookie.
 *
 * Ninguna valida reglas de negocio. Que el saldo alcance, que el saldo inicial
 * no se cargue dos veces y que la fecha no sea futura lo decide `api/` — copiar
 * esas reglas acá daría dos jueces que pueden discrepar, y el que manda es el
 * que escribe en la base (RN-ACC-02).
 */

async function mensajeDeError(res: Response, generico: string): Promise<string> {
  try {
    const cuerpo = (await res.json()) as { mensaje?: string; error?: string }
    return cuerpo.mensaje ?? cuerpo.error ?? generico
  } catch {
    return generico
  }
}

async function enviar(
  url: string,
  cuerpo: object,
  generico: string,
  alSalirBien: (r: Record<string, unknown>) => string,
  metodo = 'POST',
): Promise<EstadoDeFormulario> {
  const res = await apiServerFetchRaw(url, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })

  if (!res.ok) return { error: await mensajeDeError(res, generico) }

  const datos = (await res.json()) as Record<string, unknown>
  revalidatePath('/modulos/gastos')

  return exito(alSalirBien(datos))
}

/** Los campos que comparten las tres puertas del libro. */
function comunes(formData: FormData) {
  return {
    cuentaId: String(formData.get('cuentaId') ?? ''),
    monto: String(formData.get('monto') ?? ''),
    ocurridoEl: String(formData.get('ocurridoEl') ?? ''),
    concepto: String(formData.get('concepto') ?? ''),
  }
}

/**
 * Lo que devuelve «Registrar pago»: el estado de siempre, más los dos casos
 * del tramo 2 que no son ni éxito ni error a secas (S4, D5).
 *
 * - `facturaRepetida`: `api/` avisó que el número de factura ya está en otro
 *   egreso vigente. No se registró nada; el modal muestra las coincidencias y
 *   «Registrar igual» reenvía con la confirmación.
 * - `sinComprobante`: el gasto SÍ quedó en el libro, pero el archivo no subió.
 *   Sin token a propósito: el modal no se cierra y ofrece adjuntarlo ahí mismo,
 *   en vez de mostrar el formulario otra vez e invitar a cargar el gasto dos
 *   veces.
 */
export interface EstadoDeRegistroDeGasto extends EstadoDeFormulario {
  facturaRepetida?: { mensaje: string; coincidencias: CoincidenciaDeFactura[] }
  sinComprobante?: { movimientoId: string; mensaje: string }
}

/**
 * Sube un comprobante al movimiento — `POST /gastos/movimientos/:id/comprobante`.
 *
 * El base64 se arma ACÁ, en el servidor: el navegador manda el archivo crudo
 * en el `multipart` del Server Action y nunca ve `api/` (ADR-0002). Devuelve el
 * mensaje de error de `api/`, o `null` si subió.
 */
async function subirComprobante(movimientoId: string, archivo: File): Promise<string | null> {
  const contenidoBase64 = Buffer.from(await archivo.arrayBuffer()).toString('base64')

  const res = await apiServerFetchRaw(
    `/gastos/movimientos/${encodeURIComponent(movimientoId)}/comprobante`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: archivo.name, tipoMime: archivo.type, contenidoBase64 }),
    },
  )

  return res.ok ? null : mensajeDeError(res, 'No pudimos subir el comprobante.')
}

/**
 * Registrar un gasto — la razón de ser del módulo.
 *
 * `proveedorId`, `beneficiario` y `numeroDeFactura` solo viajan si los
 * cargaron: son opcionales a propósito. Exigir proveedor llevaría a dar de alta
 * «EPM» para pagar la luz, y exigir factura dejaría sin registrar el gasto que
 * no la tiene — que es exactamente cuando la caja descuadra.
 *
 * ── El comprobante va DESPUÉS del egreso (D5) ───────────────────────────────
 *
 * `api/` lo cuelga del movimiento, así que primero tiene que existir. Un
 * archivo que se sabe inválido —más de 5 MB, un tipo que no es PDF ni imagen—
 * se rechaza antes de registrar nada: subirlo después fallaría seguro, y el
 * gasto quedaría a medias.
 */
export async function registrarGastoAction(
  _previo: EstadoDeRegistroDeGasto,
  formData: FormData,
): Promise<EstadoDeRegistroDeGasto> {
  const proveedorId = String(formData.get('proveedorId') ?? '').trim()
  const beneficiario = String(formData.get('beneficiario') ?? '').trim()
  const numeroDeFactura = String(formData.get('numeroDeFactura') ?? '').trim()
  const confirmarFacturaRepetida = formData.get('confirmarFacturaRepetida') === 'si'

  const comprobante = formData.get('comprobante')
  const archivo = esArchivoElegido(comprobante) ? comprobante : null
  const problema = archivo ? problemaDelComprobante(archivo) : null
  if (problema) return { error: problema }

  const res = await apiServerFetchRaw('/gastos/egresos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...comunes(formData),
      tipoDeEgreso: String(formData.get('tipoDeEgreso') ?? ''),
      ...(proveedorId && { proveedorId }),
      ...(beneficiario && { beneficiario }),
      ...(numeroDeFactura && { numeroDeFactura }),
      ...(confirmarFacturaRepetida && { confirmarFacturaRepetida: true }),
    }),
  })

  if (!res.ok) {
    const generico = 'No pudimos registrar el gasto.'
    if (res.status !== 409) return { error: await mensajeDeError(res, generico) }

    /* Un 409 puede ser otra cosa: solo FACTURA_REPETIDA se puede confirmar. */
    const cuerpo = (await res.json().catch(() => ({}))) as {
      code?: string
      mensaje?: string
      coincidencias?: CoincidenciaDeFactura[]
    }
    if (cuerpo.code !== 'FACTURA_REPETIDA') return { error: cuerpo.mensaje ?? generico }

    return {
      facturaRepetida: {
        mensaje: cuerpo.mensaje ?? 'Ese número de factura ya está registrado en otro gasto.',
        coincidencias: cuerpo.coincidencias ?? [],
      },
    }
  }

  const creado = (await res.json()) as { id?: unknown; monto?: unknown }
  const monto = pesos(String(creado.monto))
  revalidatePath('/modulos/gastos')

  if (!archivo) return exito(`Gasto de ${monto} registrado.`)

  const fallo = await subirComprobante(String(creado.id), archivo)
  if (fallo) {
    return {
      sinComprobante: {
        movimientoId: String(creado.id),
        mensaje: `El gasto de ${monto} quedó registrado, pero sin comprobante: ${fallo}`,
      },
    }
  }

  return exito(`Gasto de ${monto} registrado, con su comprobante.`)
}

/**
 * Adjuntar el comprobante a un movimiento que ya está en el libro — S4, D5.
 *
 * Mismo permiso y alcance que crear el egreso; uno por movimiento (`api/`
 * responde 409 si ya tiene). Su mensaje pasa tal cual.
 */
export async function adjuntarComprobanteAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const movimientoId = String(formData.get('movimientoId') ?? '')
  const comprobante = formData.get('comprobante')

  if (!esArchivoElegido(comprobante)) return { error: 'Elija el archivo del comprobante.' }

  const problema = problemaDelComprobante(comprobante)
  if (problema) return { error: problema }

  const fallo = await subirComprobante(movimientoId, comprobante)
  if (fallo) return { error: fallo }

  revalidatePath('/modulos/gastos')

  return exito('Comprobante adjuntado.')
}

export async function registrarIngresoAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  return enviar(
    '/gastos/ingresos',
    { ...comunes(formData), tipoDeIngreso: String(formData.get('tipoDeIngreso') ?? '') },
    'No pudimos registrar el ingreso.',
    (r) => `Ingreso de ${pesos(String(r.monto))} registrado.`,
  )
}

/**
 * El saldo inicial — la plata que ya había cuando la cuenta entró al sistema.
 *
 * Una sola vez por cuenta (RN-GAS-04): cargarlo dos veces es la misma plata
 * contada dos veces. `api/` lo rechaza y explica por qué.
 */
export async function registrarSaldoInicialAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  return enviar(
    '/gastos/saldo-inicial',
    comunes(formData),
    'No pudimos cargar el saldo inicial.',
    (r) => `Saldo inicial de ${pesos(String(r.monto))} cargado.`,
  )
}

/**
 * Anular un movimiento — no se edita, se anula con motivo (RN-GAS-05).
 *
 * El motivo es obligatorio y de al menos 10 caracteres porque es lo que va a
 * explicar el descuadre dentro de tres meses.
 */
export async function anularMovimientoAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const id = String(formData.get('movimientoId') ?? '')

  return enviar(
    `/gastos/movimientos/${id}/anulacion`,
    { motivo: String(formData.get('motivo') ?? '') },
    'No pudimos anular el movimiento.',
    (r) => `Movimiento de ${pesos(String(r.monto))} anulado.`,
  )
}

/** El monto de un traslado sale de su pata de salida: las dos son iguales. */
function montoDelTraslado(r: Record<string, unknown>): string {
  return pesos(String((r.salida as { monto?: unknown } | undefined)?.monto ?? ''))
}

/**
 * Mover plata de una cuenta a otra — S2, D2.
 *
 * Viajan exactamente los cinco campos de `esquemaDeTraslado` en `api/`. Que el
 * origen tenga saldo, que las dos estén activas y que no sean la misma lo
 * decide `api/`, y su mensaje pasa tal cual.
 */
export async function trasladarAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  return enviar(
    '/gastos/traslados',
    {
      cuentaOrigenId: String(formData.get('cuentaOrigenId') ?? ''),
      cuentaDestinoId: String(formData.get('cuentaDestinoId') ?? ''),
      monto: String(formData.get('monto') ?? ''),
      ocurridoEl: String(formData.get('ocurridoEl') ?? ''),
      concepto: String(formData.get('concepto') ?? ''),
    },
    'No pudimos hacer el traslado.',
    (r) => `Traslado de ${montoDelTraslado(r)} registrado.`,
  )
}

/**
 * Anular un traslado ENTERO — las dos patas juntas, con un solo motivo.
 *
 * Una pata sola no se anula por `/gastos/movimientos/:id/anulacion`: `api/` lo
 * rechaza con 409, porque haría aparecer o desaparecer plata.
 */
export async function anularTrasladoAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const id = String(formData.get('trasladoId') ?? '')

  return enviar(
    `/gastos/traslados/${id}/anulacion`,
    { motivo: String(formData.get('motivo') ?? '') },
    'No pudimos anular el traslado.',
    (r) => `Traslado de ${montoDelTraslado(r)} anulado.`,
  )
}

/** El campo opcional, solo si trae algo: un texto en blanco no es un motivo. */
function siTrae(formData: FormData, campo: string): Record<string, string> {
  const valor = String(formData.get(campo) ?? '').trim()

  return valor ? { [campo]: valor } : {}
}

/**
 * Contar una caja — S3, D4.
 *
 * Viajan los cuatro campos de `POST /conteos-de-caja`; el motivo solo si lo escribieron.
 * Que sea obligatorio con diferencia, que la cuenta sea una caja y que no haya
 * otro conteo pendiente lo decide `api/`, y su mensaje pasa tal cual.
 *
 * Cualquier diferencia queda `pendiente`: el libro no se ajusta hasta que un
 * administrador lo apruebe (A1). El aviso de éxito lo dice para que nadie
 * busque el ajuste en el libro y crea que se perdió.
 */
export async function contarLaCajaAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  return enviar(
    '/conteos-de-caja',
    {
      cuentaId: String(formData.get('cuentaId') ?? ''),
      contado: String(formData.get('contado') ?? ''),
      ocurridoEl: String(formData.get('ocurridoEl') ?? ''),
      ...siTrae(formData, 'motivo'),
    },
    'No pudimos registrar el conteo.',
    (r) => {
      if (r.estado === 'cuadrado') return 'ConteoDeCaja registrado: la caja cuadra con el libro.'

      const diferencia = String(r.diferencia ?? '')
      const cual = diferencia.startsWith('-') ? 'faltante' : 'sobrante'

      return `ConteoDeCaja registrado con un ${cual} de ${pesos(diferencia.replace('-', ''))}. Espera la aprobación de un administrador.`
    },
  )
}

/**
 * Aprobar un conteo — escribe el ajuste en el libro (D4).
 *
 * La nota es opcional. Un faltante que dejaría la caja en negativo lo rechaza
 * `api/` (RN-GAS-03) y su mensaje queda en el modal.
 */
export async function aprobarConteoDeCajaAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const id = String(formData.get('conteoId') ?? '')

  return enviar(
    `/conteos-de-caja/${id}/aprobacion`,
    siTrae(formData, 'nota'),
    'No pudimos aprobar el conteo.',
    () => 'ConteoDeCaja aprobado: el libro quedó ajustado.',
  )
}

/** Rechazar un conteo — con nota obligatoria, y sin tocar el libro (D4). */
export async function rechazarConteoDeCajaAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const id = String(formData.get('conteoId') ?? '')

  return enviar(
    `/conteos-de-caja/${id}/rechazo`,
    { nota: String(formData.get('nota') ?? '') },
    'No pudimos rechazar el conteo.',
    () => 'ConteoDeCaja rechazado: el libro no cambió.',
  )
}

/** Dar de alta una cuenta bancaria. Las dos cajas ya existen y son únicas. */
export async function crearCuentaBancariaAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  return enviar(
    '/cuentas',
    {
      nombre: String(formData.get('nombre') ?? ''),
      banco: String(formData.get('banco') ?? ''),
      numero: String(formData.get('numero') ?? ''),
      tipoDeCuentaBancaria: String(formData.get('tipoDeCuentaBancaria') ?? 'ahorros'),
    },
    'No pudimos crear la cuenta.',
    (r) => `${r.nombre} quedó cargada.`,
  )
}

export async function cambiarEstadoDeCuentaAction(
  _previo: EstadoDeFormulario,
  formData: FormData,
): Promise<EstadoDeFormulario> {
  const id = String(formData.get('cuentaId') ?? '')
  const activa = formData.get('activa') === 'si'

  return enviar(
    `/cuentas/${id}/estado`,
    { activa },
    'No pudimos cambiar el estado de la cuenta.',
    (r) => `${r.nombre} quedó ${activa ? 'activa' : 'inactiva'}.`,
    'PATCH',
  )
}

export type { EstadoDeFormulario }
