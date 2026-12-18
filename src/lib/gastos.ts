import type { TipoDeEgreso, TipoDeIngreso } from './api-types'

/**
 * Los tipos de gasto, como se eligen y como se leen — M17.
 *
 * ── Por qué el orden no es el del enum ──────────────────────────────────────
 *
 * El enum de `api/` está agrupado por naturaleza; este desplegable está ordenado
 * por **cuántas veces al mes se usa**. Lo que se paga todos los meses va arriba:
 * recibos, arriendo, nómina. Un desplegable alfabético obliga a leer catorce
 * opciones para encontrar la que se usa cuatro veces por semana.
 *
 * `otro` va último a propósito: es la salida, no la primera opción.
 */
export const TIPOS_DE_EGRESO: readonly TipoDeEgreso[] = [
  'energia',
  'acueducto',
  'gas',
  'internet',
  'arriendo',
  'nomina',
  'transporte',
  'servicio',
  'mantenimiento',
  'repuesto',
  'software',
  'litografia',
  'impuesto',
  'comision_bancaria',
  'devolucion_a_cliente',
  'equipo',
  'mueble',
  'otro',
] as const

/**
 * Cómo se lee cada tipo en la pantalla.
 *
 * `Record<TipoDeEgreso, string>` y no un objeto suelto: si `api/` agrega un tipo
 * y acá no se le pone etiqueta, **esto no compila**. Es la misma defensa que
 * `NOMBRE` en las columnas de reportes.
 */
export const ETIQUETA_DE_EGRESO: Record<TipoDeEgreso, string> = {
  energia: 'Energía',
  acueducto: 'Agua',
  gas: 'Gas',
  internet: 'Internet',
  arriendo: 'Arriendo',
  nomina: 'Nómina',
  transporte: 'Transporte',
  servicio: 'Servicio',
  mantenimiento: 'Mantenimiento',
  repuesto: 'Repuesto',
  software: 'Software',
  litografia: 'Litografía',
  impuesto: 'Impuesto',
  comision_bancaria: 'Comisión bancaria',
  devolucion_a_cliente: 'Devolución a cliente',
  equipo: 'Equipo',
  mueble: 'Mueble',
  otro: 'Otro',
}

/** La ayuda de cada tipo, para que nadie tenga que adivinar dónde va un gasto. */
export const AYUDA_DE_EGRESO: Record<TipoDeEgreso, string> = {
  energia: 'El recibo de la luz',
  acueducto: 'Acueducto y alcantarillado',
  gas: 'El recibo del gas',
  internet: 'El internet del local',
  arriendo: 'El local, la bodega',
  nomina: 'Sueldos y quincenas',
  transporte: 'Gasolina, fletes, domicilios',
  servicio: 'Mano de obra, contrataciones, desarrollo',
  mantenimiento: 'De la planta y de los equipos',
  repuesto: 'Piezas de la planta de tratamiento',
  software: 'Hosting, licencias y suscripciones — el internet va aparte',
  litografia: 'Facturas, stickers, publicidad, banners',
  impuesto: 'Impuestos y declaraciones',
  comision_bancaria: 'Cuota de manejo, 4x1000, costo de transferencia',
  devolucion_a_cliente: 'La plata que vuelve cuando el cliente devuelve algo que ya pagó',
  equipo: 'Computadores, teléfonos, impresoras',
  mueble: 'Mesas, estantes, sillas',
  otro: 'Lo que no encaja en ninguno — queda para revisar',
}

/**
 * Los tipos agrupados, como se leen en el desplegable.
 *
 * ── Por qué agrupar y no agregar una columna «categoría» ────────────────────
 *
 * Catorce opciones planas se recorren leyéndolas todas. Agrupadas, el ojo salta
 * al grupo y después elige dentro — tres o cuatro por grupo, que es lo que se
 * compara de un vistazo.
 *
 * La agrupación es **de pantalla**: no viaja a `api/`, no se guarda y no hay una
 * segunda columna que mantener de acuerdo con el tipo. Un grupo mal elegido se
 * corrige editando este archivo; una columna mal llenada hay que migrarla.
 *
 * El orden de los grupos es el de frecuencia, igual que el de `TIPOS_DE_EGRESO`:
 * lo que se paga todos los meses va arriba.
 */
export const GRUPOS_DE_EGRESO: ReadonlyArray<{
  titulo: string
  tipos: readonly TipoDeEgreso[]
}> = [
  /*
   * Los servicios públicos van en su propio grupo y uno por empresa que
   * factura. Agrupados en un solo «recibo público» no se podía contestar
   * «¿cuánto se me va en luz?» — que es la pregunta que se hace de verdad.
   */
  { titulo: 'Servicios públicos', tipos: ['energia', 'acueducto', 'gas', 'internet'] },
  { titulo: 'Todos los meses', tipos: ['arriendo', 'nomina'] },
  { titulo: 'La operación', tipos: ['transporte', 'servicio', 'mantenimiento', 'repuesto'] },
  {
    titulo: 'Administración',
    tipos: ['software', 'litografia', 'impuesto', 'comision_bancaria'],
  },
  { titulo: 'Compras y equipo', tipos: ['equipo', 'mueble', 'otro'] },
  /*
   * `devolucion_a_cliente` NO está en ningún grupo, a propósito — RN-GAS-22.
   * Ese egreso lo escribe la devolución en su propia transacción; ofrecerlo acá
   * dejaría que alguien lo cargue a mano y la misma plata saldría dos veces.
   * `api/` lo rechaza igual. Está en `TIPOS_DE_EGRESO` porque el libro tiene
   * que saber cómo se llama un movimiento ya escrito.
   */
] as const

/**
 * Los cinco orígenes que existen — espejo del enum `tipo_de_ingreso` de `api/`.
 *
 * `recaudo_de_ventas` está acá y tiene que seguir estando: lo escribe la venta
 * al cobrarse (RN-GAS-21) y las filas cargadas a mano antes del 15-dic-2026 lo
 * usan, así que el libro necesita saber cómo se llaman.
 *
 * Para OFRECERLO en un formulario está la lista de abajo, que no es esta.
 */
export const TIPOS_DE_INGRESO: readonly TipoDeIngreso[] = [
  'recaudo_de_ventas',
  'aporte_socio',
  'prestamo',
  'devolucion_de_proveedor',
  'otro',
] as const

/**
 * Los que alguien puede elegir al registrar un ingreso — RN-GAS-21.
 *
 * Sin el recaudo de ventas. La venta cobrada en el acto y el abono de un
 * crédito escriben el suyo en su propia transacción; cargarlo de nuevo acá
 * cuenta la misma plata dos veces, una en el saldo de la cuenta y otra en «de
 * ventas del día» del cierre de caja, que filtra por ese tipo.
 *
 * `api/` lo rechaza igual, con `RECAUDO_NO_SE_CARGA_A_MANO`. Esta lista es para
 * que la pantalla no ofrezca algo que va a fallar.
 */
export const TIPOS_DE_INGRESO_A_MANO: readonly TipoDeIngreso[] = TIPOS_DE_INGRESO.filter(
  (t) => t !== 'recaudo_de_ventas',
)

export const ETIQUETA_DE_INGRESO: Record<TipoDeIngreso, string> = {
  recaudo_de_ventas: 'Recaudo de ventas',
  aporte_socio: 'Aporte de socio',
  prestamo: 'Préstamo',
  devolucion_de_proveedor: 'Devolución de proveedor',
  otro: 'Otro',
}

export const ETIQUETA_DE_CUENTA = {
  caja_menor: 'Caja menor',
  caja_mayor: 'Caja mayor',
  banco: 'Banco',
} as const
