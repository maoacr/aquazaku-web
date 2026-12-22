import type { Role } from './roles'

/**
 * Formas que devuelve `api/`.
 *
 * Se declaran una sola vez y acá: si cada página redeclarara las suyas, el día
 * que `api/` agregue un campo habría que buscarlo en varios archivos, y el día
 * que lo renombre nadie se enteraría hasta ver la pantalla vacía.
 *
 * Verificadas contra `api/src/modules/users/service.ts`,
 * `api/src/modules/audit/query.ts` y `api/src/db/schema.ts`.
 */

/** `GET /users` y `GET /users/:id`. */
export interface UsuarioListado {
  id: string
  email: string
  name: string
  status: 'active' | 'inactive'
  mustChangePassword: boolean
  roles: Role[]
  createdAt: string
}

/** Una fila de `GET /audit`. */
export interface RegistroDeAuditoria {
  id: number
  userId: string | null
  /**
   * Nombre resuelto por `api/` con un LEFT JOIN.
   *
   * `null` significa que la cuenta se borró y el registro sobrevivió —
   * `audit_log` no tiene FK a `users` justamente para eso. La pantalla lo
   * muestra como "(cuenta eliminada)", no como un espacio en blanco.
   */
  userName: string | null
  userEmail: string | null
  rolEjercido: string[] | null
  action: string
  resource: string | null
  resourceId: string | null
  result: 'ok' | 'denied'
  requestId: string | null
  ip: string | null
  userAgent: string | null
  payload: unknown
  createdAt: string
}

/** `GET /audit`. */
export interface PaginaDeAuditoria {
  filas: RegistroDeAuditoria[]
  /** `null` significa que no hay más: el botón "cargar más" se oculta. */
  siguienteCursor: number | null
}

/**
 * Una fila de `GET /productos` — M1.
 *
 * Los montos y `litros` llegan como **string**: la columna es `numeric` y
 * Drizzle la serializa así. Pasarlos por un float del lenguaje es exactamente
 * donde se pierde el peso que después no cuadra en el cierre, así que se
 * muestran y se reenvían tal cual, sin convertir.
 */
export interface Producto {
  id: string
  /** Generado por api/ — RN-CAT-11. La identidad es el `id`, no esto. */
  codigo: string
  nombre: string
  presentacion: 'paca' | 'botellon'
  contenidoMl: number
  unidades: number
  /** Derivado en la base desde contenido × unidades. Nunca se escribe. */
  litros: string
  precioResidencial: string
  precioComercial: string
  /** Piso absoluto: ningún descuento lo perfora (RN-CAT-04). */
  precioMinimo: string
  precioIncluyeImpuestos: boolean
  tarifaIvaPorcentaje: string
  activo: boolean
  createdAt: string
  updatedAt: string
}

/** Una fila de `GET /stock` — M2. Las tres cifras salen de la misma consulta. */
export interface ResumenDeStock {
  productoId: string
  codigo: string
  nombre: string
  activo: boolean
  total: number
  /** Lo que se puede vender hoy: excluye lo vencido. */
  vendible: number
  /**
   * Vencido con saldo. **No es lo mismo que descartado**: el producto sigue
   * físicamente en la bodega ocupando lugar, y descartarlo es un acto de
   * alguien, no una consecuencia del calendario.
   */
  vencido: number
}

/** Un lote con saldo — `GET /stock/:productoId/lotes`, en orden FIFO. */
export interface LoteConSaldo {
  id: string
  codigo: string
  saldo: number
  fechaEmpaque: string
  fechaVencimiento: string
}

export type TipoDeMovimiento = 'produccion' | 'ajuste' | 'descarte' | 'venta' | 'devolucion'
export type CausaDeDescarte = 'falla_produccion' | 'mal_manejo_cliente' | 'vencido' | 'otro'

/** Una fila del libro — `GET /stock/movimientos`. */
export interface MovimientoDeStock {
  id: number
  loteId: string
  loteCodigo: string
  productoCodigo: string
  /** Positivo entra, negativo sale. Nunca cero. */
  cantidad: number
  tipo: TipoDeMovimiento
  motivo: string | null
  causa: CausaDeDescarte | null
  documentoId: string | null
  registradoPor: string | null
  /** `null` significa que la cuenta se borró y el movimiento sobrevivió. */
  registradoPorNombre: string | null
  createdAt: string
}

export interface PaginaDeMovimientos {
  filas: MovimientoDeStock[]
  siguienteCursor: number | null
}

/**
 * Un insumo de empaque — M3.
 *
 * `saldo` está SIEMPRE en unidades, aunque las bolsas se compren por kilo
 * (RN-INS-02). `equivalenciaPorKilo` en `null` no es un dato faltante por
 * descuido: es la medición de planta que todavía no se hizo, y mientras siga
 * así la entrada por kilos se rechaza en vez de estimar.
 */
export interface InsumoListado {
  id: string
  codigo: string
  nombre: string
  unidad: 'unidad'
  minimo: number
  saldo: number
  /** Unidades por kilo. `null` hasta medirlo — pregunta 37. */
  equivalenciaPorKilo: string | null
  activo: boolean
  /** Resuelto por `api/`: la pantalla no repite la comparación. */
  bajoMinimo: boolean
}

export interface MovimientoDeInsumo {
  id: number
  insumoId: string
  cantidad: number
  tipo: 'compra' | 'ajuste' | 'descarte' | 'produccion'
  motivo: string | null
  causa: string | null
  /** Los dos juntos o los dos nulos: es lo que hace auditable la conversión. */
  kilos: string | null
  equivalencia: string | null
  registradoPor: string | null
  createdAt: string
}

/* ── Producción y agua — M4 ─────────────────────────────────────────────── */

/**
 * Un cierre del día — `GET /produccion`.
 *
 * No se edita ni se borra (RN-PRD-08): mueve el agua, el stock y los insumos
 * de una vez, y cambiarlo después dejaría los tres saldos sin explicación. Una
 * corrección es un ajuste posterior, con motivo y responsable.
 *
 * `caudalGpm` y `litrosProcesados` van juntos o van los dos en `null`: sin
 * caudal medido no hay litros procesados que calcular, y la base lo obliga con
 * un CHECK. Un cierre sin ellos sigue siendo válido — el envasado se sabe
 * aunque el procesamiento no.
 */
export interface CierreDeProduccion {
  id: string
  /** `YYYY-MM-DD`. Uno por día — RN-PRD-22. */
  fecha: string
  minutosProcesando: number
  /** `numeric` en la base, así que llega como string. `null` hasta medirlo. */
  caudalGpm: string | null
  litrosProcesados: number | null
  pacas600: number
  pacas300: number
  botellonesLlenados: number
  botellonesLavados: number
  /** Lo que salió del tanque procesado ese día. Guardado, no recalculado. */
  litrosConsumidos: number
  nivelObservado: NivelDeTanque | null
  registradoPor: string | null
  createdAt: string
}

export type Tanque = 'crudo' | 'procesado'

/** Los cinco niveles que el ojo distingue — RN-PRD-11. No hay medidor. */
export type NivelDeTanque = 'vacio' | 'un_cuarto' | 'medio' | 'tres_cuartos' | 'lleno'

/** El saldo de un tanque — `GET /tanques`. */
export interface SaldoDeAgua {
  tanque: Tanque
  /** Lo que dice el libro. **Este manda** — RN-PRD-14. */
  litros: number
  capacidad: number
  /** El nivel al que corresponde ese saldo, para poder compararlo con el ojo. */
  nivelCalculado: NivelDeTanque
}

/**
 * El resultado de comparar el libro contra lo que se vio —
 * `GET /tanques/reconciliacion`. **No escribe nada.**
 */
export interface Reconciliacion {
  tanque: Tanque
  litrosCalculados: number
  nivelCalculado: NivelDeTanque
  nivelObservado: NivelDeTanque
  /** El rango de litros que representa el nivel observado. */
  banda: { nivel: NivelDeTanque; desde: number; hasta: number }
  cuadra: boolean
  /** Litros hasta el CENTRO de la banda. Es una sugerencia, no una corrección. */
  ajusteSugerido: number
}

/**
 * Los números con los que el cierre calcula — `GET /produccion/parametros`.
 *
 * Existen como endpoint para que la vista previa NO copie `3.785` ni `0.7`.
 * Los dos están marcados para cambiar —el galón puede ser imperial (pregunta
 * 4) y el rendimiento es RN-PRD-12, que se revisa cuando se mida de verdad— y
 * una pantalla que promete el número viejo hace que se confirme creyendo otra
 * cosa.
 */
export interface ParametrosDeProduccion {
  litrosPorGalon: number
  /** Fracción utilizable del agua cruda. `0.7` = 70 %. */
  rendimiento: number
  /** Qué se consume por cada botellón envasado, uno de cada uno. */
  insumosPorBotellon: string[]
}

/** Lo que devuelve `POST /produccion/cierres`. */
export interface ResultadoDelCierre {
  cierre: CierreDeProduccion
  /** Un lote por producto envasado — RN-PRD-23. */
  lotes: { codigo: string; productoId: string; cantidad: number }[]
}

/* ── Clientes — M5 ──────────────────────────────────────────────────────── */

export type TipoDeCliente = 'residencial' | 'comercial'
export type TipoDeDocumento = 'CC' | 'NIT'
export type EstadoDeVerificacion = 'pendiente' | 'verificado'
export type MetodoDeVerificacion = 'seller_manual' | 'pos_manual' | 'admin_oficial'

/**
 * Un cliente — M5.
 *
 * `documento` lo arma `api/` con el dígito de verificación calculado
 * (`900123456-8`). **No está guardado**: el DV es una función del número base,
 * definida por norma, y guardarlo abriría la puerta a que las dos copias digan
 * cosas distintas. `numeroDocumento` es lo que sí vive en la base.
 */
/**
 * Lo mínimo para trabajar con un cliente YA elegido.
 *
 * Es lo único que el buscador muestra y lo único que el mostrador necesita para
 * cobrar: el nombre y el documento para que quien atiende confirme que es esa
 * persona, y el `tipo` porque decide la lista de precios.
 *
 * Existe separado de `Cliente` porque la lista de ventas resuelve estos cuatro
 * campos en el mismo `JOIN` que ya hacía, y con eso alcanza para precargar el
 * modal de corrección (RN-VEN-16). Exigir el `Cliente` completo obligaría a una
 * consulta más por venta para mostrar un nombre que ya viajó.
 */
export interface ClienteElegido {
  id: string
  nombre: string
  /** Ya armado para mostrar. Calculado, no almacenado. */
  documento: string
  tipo: TipoDeCliente
}

export interface Cliente extends ClienteElegido {
  id: string
  /**
   * El nombre que se muestra. Lo **genera la base** a partir de las partes, o
   * del nombre libre cuando no hay partes. Nunca se manda al crear ni al
   * editar: se manda lo que lo compone.
   */
  nombre: string
  /** El de un negocio, o el de alguien cargado sin partir. */
  nombreLibre: string | null
  primerNombre: string | null
  segundoNombre: string | null
  apellidos: string | null
  /** Como la conocen en el pueblo. No entra en `nombre`. */
  apodo: string | null
  tipoDocumento: TipoDeDocumento
  /** El número base, normalizado: sin puntos, sin guion, sin DV. */
  numeroDocumento: string
  verificacionEstado: EstadoDeVerificacion
  verificadoPor: string | null
  verificadoEn: string | null
  verificacionMetodo: MetodoDeVerificacion | null
  creditoHabilitado: boolean
  /** `numeric` en la base. `null` es SIN TOPE, y es el default — RN-CLI-12. */
  creditoLimite: string | null
  activo: boolean
  createdAt: string
  updatedAt: string
}

/**
 * El aviso de que el mismo número ya existe con el OTRO tipo de documento.
 *
 * No es un error: el NIT de una persona natural se basa en su cédula, así que
 * puede ser la misma persona. También puede ser un duplicado. La base no puede
 * distinguirlos, así que avisa y deja decidir.
 */
export interface AvisoDeCruce {
  clienteExistente: { id: string; nombre: string; tipoDocumento: TipoDeDocumento }
  mensaje: string
}

export interface Telefono {
  id: string
  numero: string
  /** «celular del dueño», «el local», «la señora del frente». */
  etiqueta: string | null
  activo: boolean
}

export interface Direccion {
  id: string
  clienteId: string
  /** Lo único obligatorio: es lo que el operador busca en la lista. */
  etiqueta: string

  /*
   * Todo lo de ubicación es opcional. Aquazaku reparte en pueblos donde hay
   * direcciones que son «Vereda La Peña, casa de tabla azul» y no se dejan
   * descomponer — exigir la estructura bloquearía un cliente real.
   */
  viaTipo: string | null
  viaNumero: string | null
  viaLetra: string | null
  placaNumero: string | null
  placaLetra: string | null
  placaSegundo: string | null
  placaLetraFinal: string | null
  complemento: string | null
  municipio: string | null
  departamento: string | null
  direccion: string | null
  indicaciones: string | null
  latitud: string | null
  longitud: string | null

  /**
   * Cómo se escribe, ya armada por `api`.
   *
   * Viaja con el dato porque la función que la compone vive allá y `web` no
   * puede importarla. Si cada pantalla la armara, en tres meses habría tres
   * formatos y quien maneja el camión los leería como direcciones distintas.
   */
  legible: string

  activa: boolean
  createdAt: string
}

/**
 * Una dirección del listado de la ficha, con lo que tiene prestado.
 *
 * ── Por qué es un tipo aparte y no un campo opcional en `Direccion` ─────────
 *
 * Porque el conteo lo manda el LISTADO y no las otras dos respuestas:
 * `POST /clientes/:id/direcciones` y `PATCH /direcciones/:id` devuelven una
 * dirección sola, y agregarla o editarla no mueve ninguna base.
 *
 * Con `basesPrestadas?: number` el compilador dejaría pasar un `undefined` ahí
 * donde la pantalla pregunta «¿cuántas se van a devolver?», y `undefined` se
 * pinta como «ninguna» justo antes de devolverlas. Es la misma trampa que los
 * cuatro saldos en `null` de la ficha: el hueco no se ve, se lee como un cero.
 */
export type DireccionConBases = Direccion & {
  /** Cuántas bases hay prestadas en esta puerta — vuelven al parque si se da de baja. */
  basesPrestadas: number
}

/**
 * La ficha — `GET /clientes/:id`.
 *
 * ── Dos saldos acá, dos en otra ruta, y es por permisos ─────────────────────
 *
 * RN-CLI-06 nombra cuatro cuentas que no se mezclan. Las de ACTIVOS —bases y
 * botellones— viajan con la ficha y son números: se cuentan. Las de PLATA
 * —deuda y cargos pendientes— se piden aparte en `GET /clientes/:id/deuda`,
 * que exige `cobros:ver` mientras la ficha exige `clientes:ver`.
 *
 * Hasta el 10-oct-2026 los cuatro llegaban en `null`, con una nota que decía
 * que los módulos no existían. Existían. Y el `null` no era inofensivo: el
 * modal de desactivar lee estos dos y afirmaba «este cliente no tiene bases ni
 * botellones a su nombre» SIEMPRE, justo antes de devolverlas al parque.
 */
export interface FichaDeCliente extends Cliente {
  direcciones: DireccionConBases[]
  /** M14: viajan con la ficha — quien abre un cliente para llamarlo ya tiene el número. */
  telefonos: Telefono[]
  saldos: {
    /** Prestadas a cualquiera de sus direcciones — RN-BAS-04. */
    bases: number
    /** En su poder, fungibles — RN-ENV-04. */
    botellones: number
  }
}

/* ── Ventas — M6 ────────────────────────────────────────────────────────── */

export type MedioDePago = 'efectivo' | 'transferencia' | 'credito'
/**
 * Una venta confirmada no se edita — RN-VEN-02. Tiene dos salidas.
 *
 * `anulada` es «no debió existir»; `corregida` es «ocurrió, pero quedó mal
 * escrita» y la reemplaza otra venta (RN-VEN-16). Las dos comparten lo que
 * importa: ninguna está confirmada, así que ninguna cuenta.
 */
export type EstadoDeVenta = 'confirmada' | 'anulada' | 'corregida'
export type CanalDeVenta = 'mostrador' | 'whatsapp' | 'ruta'

/**
 * Un recargo por daño a una base (`dano_base`) es una venta sin productos: no
 * tiene líneas —la base lo impide con un trigger— y suma a los cargos
 * pendientes, no a la deuda (RN-BAS-08).
 */
export type TipoDeVenta = 'producto' | 'dano_base'

export interface Venta {
  id: string
  clienteId: string | null
  tipoClienteAlMomento: TipoDeCliente | null
  medioDePago: MedioDePago
  canal: CanalDeVenta
  tipo: TipoDeVenta
  estado: EstadoDeVenta
  /** `numeric` en la base: llega como string y se compara como string. */
  total: string
  codigoDescuentoId: string | null
  requiereFacturaElectronica: boolean
  registradoPor: string | null
  createdAt: string
  anuladaPor: string | null
  anuladaEn: string | null
  motivoAnulacion: string | null
  /** La venta que esta reemplaza porque estaba mal — RN-VEN-16. */
  corrigeAId: string | null
  /** La venta que reemplaza a esta. Con esto, `estado` es `corregida`. */
  corregidaPorId: string | null
  /** Cuántos botellones se llevaron de la planta. RN-VEN-17. */
  botellonesEntregados: number
  /** Cuántos botellones trajo el cliente en esta transacción. RN-VEN-17. */
  botellonesRecibidos: number

  /**
   * A dónde se entregó — RN-VEN-18.
   *
   * `null` en la venta de mostrador sin cliente, y también en las que se
   * registraron antes de que la columna existiera: no se rellenaron hacia
   * atrás porque rellenar habría sido inventar.
   *
   * La etiqueta —«la casa», «el local»— es lo que se lee de un vistazo; la
   * nomenclatura completa la arma `api/` y la trae el selector cuando hace
   * falta elegir.
   */
  direccionId: string | null
  direccionEtiqueta: string | null
}

/**
 * Una línea — RN-VEN-04 y RN-VEN-12.
 *
 * Los cuatro números están **congelados**: el precio de lista cambia, el tipo
 * del cliente cambia, los códigos vencen y el piso se mueve. Sin congelarlos, un
 * comprobante de hace seis meses se reinterpretaría con los valores de hoy.
 */
/**
 * Una fila de «últimas ventas» — `GET /ventas`.
 *
 * La lista contesta tres preguntas —qué salió, a quién y cómo se pagó— y los
 * ids no contestan ninguna. Por eso `api/` manda los nombres ya resueltos y un
 * resumen de las líneas: sin eso, esta pantalla necesitaría una consulta por
 * fila, o la tabla de clientes entera. Ver el comentario de `GET /ventas`.
 */
export interface VentaDelListado extends Venta {
  /** `null` es la venta de mostrador: compró, pagó y se fue. No es un dato que falte. */
  clienteNombre: string | null
  /** Ya armado por `api/`, que es donde vive la regla del DV. Para el modal de corrección. */
  clienteDocumento: string | null
  /** `null` significa que la cuenta se borró y la venta sobrevivió. */
  registradoPorNombre: string | null
  /** Vacío en un `dano_base`: un recargo no vendió nada. */
  lineas: {
    /** Para volver a armar la venta al corregirla — RN-VEN-16. */
    productoId: string
    productoNombre: string
    cantidad: number
    /** El precio unitario congelado. Solo se muestra si lo escribió alguien. */
    precioFinal: string
    /** Alguien escribió este precio en vez de tomarlo del catálogo — RN-VEN-15. */
    precioManual: boolean
  }[]
}

export interface LineaDeVenta {
  id: string
  ventaId: string
  productoId: string
  loteId: string
  cantidad: number
  precioListaAplicado: string
  descuentoMonto: string
  precioMinimoAplicado: string
  precioFinal: string
  /** Alguien escribió este precio a mano en vez de tomarlo del catálogo — RN-VEN-15. */
  precioManual: boolean
}

/** En qué estado volvió el producto — decide si se puede volver a vender. */
export type EstadoDevuelto = 'sano' | 'danado' | 'vencido'

/**
 * Una devolución registrada — RN-VEN-10.
 *
 * Cuelga de una LÍNEA y no de la venta: de una misma venta puede volver
 * producto más de una vez, y lo que limita cuánto es lo que esa línea vendió.
 */
export interface Devolucion {
  id: string
  ventaOrigenId: string
  lineaId: string
  cantidad: number
  estadoProducto: EstadoDevuelto
  motivo: string
  /** Cuánto se le bajó de la deuda. `'0.00'` cuando la venta se cobró en el acto. */
  montoAcreditado: string
  registradoPor: string | null
  createdAt: string
}

/**
 * Lo que devuelve `GET /ventas/:id` — la venta de la lista, con detalle.
 *
 * Difiere de `VentaDelListado` en las líneas: la lista las AGRUPA por producto
 * —`sum(cantidad)`, sin un id por fila— y acá vienen enteras, con su `id`, que
 * es a lo que `POST /devoluciones` tiene que apuntar. A cambio no traen el
 * nombre del producto: eso sale del catálogo, igual que en el mostrador.
 *
 * Y trae las devoluciones ya hechas, que es lo único que dice cuánto queda por
 * devolver de cada línea.
 */
export interface VentaConDetalle extends Omit<VentaDelListado, 'lineas'> {
  lineas: LineaDeVenta[]
  devoluciones: Devolucion[]
}

/**
 * Lo que devuelve `POST /devoluciones` — RN-VEN-10 y RN-GAS-22.
 *
 * Las dos consecuencias, no solo el hecho: cuánto se le bajó de la deuda y si
 * el producto quedó vendible. Un «sano» vuelve al lote; un «dañado» vuelve y
 * sale como descarte, y esa diferencia es la que después explica el inventario.
 */
export interface ResultadoDeDevolucion {
  devolucion: Devolucion
  montoAcreditado: string
  volvioAlStock: boolean
}

/**
 * Lo que devuelve `POST /ventas/:id/correccion` — RN-VEN-16.
 *
 * Trae las DOS ventas porque la corrección es un reemplazo, no una edición: sin
 * la reemplazada, la pantalla no puede decir qué dejó de valer.
 */
export interface ResultadoDeCorreccion extends ResultadoDeVenta {
  reemplazada: Venta
}

export interface ResultadoDeVenta {
  /** La base que salió con la venta, si salió alguna — RN-BAS-03. */
  basePrestada?: { idSticker: string }
  venta: Venta
  lineas: {
    loteCodigo: string
    productoCodigo: string
    cantidad: number
    precioFinal: string
    aplicadoParcialmente: boolean
  }[]
  /** El descuento se recortó contra el piso. La venta NO se rechazó. */
  descuentoAplicadoParcialmente: boolean
}

export interface Cobro {
  id: string
  clienteId: string
  monto: string
  medioDePago: 'efectivo' | 'transferencia'
  observaciones: string | null
  registradoPor: string | null
  createdAt: string
}


/* ── Retornables — M7 ───────────────────────────────────────────────────── */

/**
 * El estado del parque de botellones — `GET /botellones`.
 *
 * La ley de conservación (`RN-ENV-02`) viaja en la respuesta a propósito: el
 * dominio pidió que fallara **ruidosamente**, y un endpoint que la calcula sin
 * decirla la deja tan silenciosa como no calcularla.
 */
export interface ParqueDeBotellones {
  enBodega: number
  /** Lo que suman todos los tenedores: la bodega más cada cliente. */
  enPoderDeAlguien: number
  /** Compras más ajustes, menos descartes. */
  registrados: number
  cuadra: boolean
  /** Cuántos faltan (negativo) o sobran (positivo). Cero cuando cuadra. */
  diferencia: number
}

export type EstadoDeBase = 'sana' | 'danada'

/**
 * Una base — el activo que SÍ tiene identidad.
 *
 * `direccionId` en `null` es la bodega: una base está en **exactamente un
 * lugar** (`RN-BAS-04`), y la bodega es uno de esos lugares.
 */
/** Dónde está una base prestada. `null` en bodega — RN-BAS-03. */
export interface UbicacionDeBase {
  direccionId: string
  etiqueta: string
  /** Ya armada por `api`, como el resto de las direcciones. */
  legible: string
  clienteId: string
  clienteNombre: string
  clienteApodo: string | null
  clienteDocumento: string | null
}

/**
 * De qué tipo es una base — RN-BAS-14.
 *
 * Copiado de `api/src/db/schema.ts` (enum `tipo_de_base`), como todo este
 * archivo. Lo ata el test espejo: si `api/` agrega un tercer tipo y acá no, el
 * desplegable no lo ofrece y nadie se entera.
 */
export type TipoDeBase = 'estructura' | 'dispensador'

export interface Base {
  /**
   * Dónde está, resuelto por `api` con un JOIN.
   *
   * Antes la pantalla lo cruzaba contra la lista de direcciones de TODOS los
   * clientes — una petición por cliente. Con mil, mil una peticiones para
   * mostrar como mucho cuarenta.
   */
  ubicacion: UbicacionDeBase | null
  id: string
  /** El ID impreso en el sticker físico — RN-BAS-10. */
  idSticker: string
  /** Estructura metálica o dispensador — RN-BAS-14. No cambia nunca. */
  tipo: TipoDeBase
  estado: EstadoDeBase
  direccionId: string | null
  danadaPor: string | null
  danadaEn: string | null
  recargoVentaId: string | null
  activa: boolean
  createdAt: string
}

export type TipoMovimientoBase = 'alta' | 'prestamo' | 'retorno' | 'dano' | 'descarte'

export interface MovimientoDeBase {
  id: number
  baseId: string
  tipo: TipoMovimientoBase
  direccionId: string | null
  /**
   * Dónde ocurrió, ya en palabras — RN-BAS-05.
   *
   * Lo arma `api/` con un `leftJoin` que NO filtra por activo: lo que pasó,
   * pasó. La pantalla lo resolvía por su cuenta pidiendo la ficha de cada
   * cliente del padrón, y además lo resolvía mal — desactivar un cliente o una
   * dirección borraba el lugar de un préstamo que sí había ocurrido.
   *
   * `null` cuando el movimiento no ocurrió en una puerta: el alta, el descarte.
   */
  lugar: string | null
  motivo: string | null
  registradoPor: string | null
  createdAt: string
}

/**
 * `GET /clientes/:id/deuda` — los DOS saldos de plata de RN-CLI-06.
 *
 * `deuda` nace de haber comprado; `cargosPendientes` nace de haber roto algo
 * prestado. Se reclaman distinto, así que se cuentan distinto.
 *
 * ── Se llamaba `CarteraDeCliente`, y había OTRA con el mismo nombre ────────
 *
 * Más abajo vive la fila de `GET /reportes/cartera`, con cinco campos
 * completamente distintos. TypeScript no se quejaba: cuando dos interfaces
 * comparten nombre las FUSIONA, y como ningún campo chocaba, el resultado era
 * una sola interfaz de ocho campos obligatorios que no corresponde a ninguna
 * de las dos respuestas reales.
 *
 * No explotaba porque `apiServerFetch<T>` es un cast en el borde del fetch —
 * una afirmación, no una comprobación— y cada pantalla leía solo sus propios
 * campos. Pero el compilador dejaba escribir `fila.deuda` sobre una fila del
 * reporte y en ejecución era `undefined`.
 */
export interface DeudaDeCliente {
  deuda: string
  cargosPendientes: string
  cobros: Cobro[]
}

/**
 * ¿Alcanzan las bases hasta el próximo pedido? — RN-BAS-13.
 *
 * Desde RN-BAS-14 viene UNA POR TIPO: `GET /bases/disponibilidad` devuelve una
 * lista. Sumar los dos parques haría que veinte estructuras libres tapen que no
 * queda ningún dispensador.
 */
export interface DisponibilidadDeBases {
  tipo: TipoDeBase
  libres: number
  prestadasEnLaVentana: number
  diasDeEntrega: number
  alcanza: boolean
}

// ── Proveedores y compras — M9 ───────────────────────────────────────────────

export interface Proveedor {
  id: string
  nombre: string
  nit: string | null
  contacto: string | null
  activo: boolean
  createdAt: string
}

export interface Compra {
  id: string
  proveedorId: string
  medioDePago: 'efectivo' | 'transferencia' | 'credito'
  /** Solo a crédito — RN-PRO-07. */
  venceEl: string | null
  pagada: boolean
  total: string
  estado: 'recibida' | 'anulada'
  createdAt: string
}

/** Una compra a crédito que ya pasó su fecha — RN-PRO-07. */
export interface CompraVencida {
  id: string
  proveedor: string
  total: string
  venceEl: string
  diasDeAtraso: number
}

// ── Contador — M11 ───────────────────────────────────────────────────────────

/**
 * Los cinco movimientos de PLATA — RN-CON-04.
 *
 * Nombre propio para no chocar con `TipoDeMovimiento`, que es el de stock. Son
 * dos ejes distintos: uno mueve producto, el otro mueve dinero.
 */
export type TipoDeMovimientoDePlata = 'venta' | 'recargo' | 'cobro' | 'devolucion' | 'compra'

export interface MovimientoDePlata {
  fecha: string
  tipo: TipoDeMovimientoDePlata
  /** El cliente o el proveedor. `null` en la venta de mostrador sin cliente. */
  contraparte: string | null
  monto: string
  /** `+1` entra plata, `−1` sale. */
  signo: 1 | -1
  medioDePago: 'efectivo' | 'transferencia' | 'credito' | null
  /**
   * El medio de pago de la venta que ORIGINÓ el movimiento — RN-CON-11.
   *
   * Solo la devolución lo trae: el suyo propio es `null` porque no mueve caja,
   * y este campo es el que dice si lo que volvió se había pactado a crédito.
   * Es lo que le permite a `api/` bajar `devengado.aCredito`.
   */
  medioDePagoDeOrigen: 'efectivo' | 'transferencia' | 'credito' | null
  /**
   * A qué bases contables aporta este hecho — RN-GAS-21.
   *
   * Una venta de contado trae las dos: se facturó y la plata entró en el mismo
   * acto. Una venta a crédito trae solo `devengo`, y su cobro —otro día— solo
   * `caja`. Es lo que evita contar esa plata dos veces.
   */
  bases: ('devengo' | 'caja')[]
  /**
   * De qué lado del devengo cae, cuando lo toca — RN-CON-11. `ingresos` suma o
   * resta a lo facturado según el `signo`; `egresos` es lo que se causó.
   * `null` cuando el hecho es solo caja, como un cobro.
   */
  renglonDeDevengo: 'ingresos' | 'egresos' | null
  documentoId: string
  detalle: string | null
}

export interface Extracto {
  desde: string
  hasta: string
  movimientos: MovimientoDePlata[]
  /**
   * Dos juegos de totales, uno por base — RN-GAS-21, RN-CON-03.
   *
   * Antes era uno solo con `entradas`/`salidas`/`neto`, y mezclaba las dos
   * bases: las ventas sumaban como entrada y los cobros también, así que una
   * venta a crédito y su cobro contaban doble. El tablero mostraba un «Neto del
   * período» inflado un 23 % (medido, nov-2026).
   */
  totales: {
    /** Lo facturado y lo causado. No es plata disponible. */
    devengado: {
      ingresos: string
      egresos: string
      /** `ingresos − egresos`. Margen del período. */
      resultado: string
      /** De los ingresos, cuánto se pactó a crédito y todavía no entró. */
      aCredito: string
      /** Cuánto de lo facturado volvió. Ya está restado de `ingresos`. */
      devoluciones: string
    }
    /** La plata que se movió de verdad. */
    caja: {
      entradas: string
      salidas: string
      neto: string
      /** El crédito no está: no es una forma de que entre plata. */
      porMedioDePago: { efectivo: string; transferencia: string }
    }
  }
}

/**
 * Una fila de `GET /reportes/cartera` — la deuda de un cliente repartida por
 * antigüedad.
 *
 * Viene ordenada por monto, de mayor a menor: la cartera existe para saber a
 * quién llamar, y esa pregunta se responde por plata, no por orden alfabético.
 * El orden es contrato del servidor — la pantalla no lo recalcula.
 *
 * Las llaves de `tramos` las decide `api/` en una sola constante (`TRAMOS` en
 * `contador/cartera.ts`), así que el día que el contador pida otros cortes,
 * las pantallas los siguen sin tocarse.
 */
export interface FilaDeCartera {
  clienteId: string
  cliente: string
  /**
   * `null` cuando el cliente se registró sin documento — RN-CLI-20.
   *
   * Decía `string` a secas y era falso: `api/` lo tipa anulable y
   * `components/reportes/cartera.tsx` ya escribía `?? 'Sin documento'`. O sea
   * que quien escribió la pantalla sabía que podía faltar, y el tipo lo
   * negaba — el `??` parecía defensa muerta y era lo único que evitaba un
   * hueco en la tabla.
   */
  documento: string | null
  total: string
  tramos: Record<string, string>
}

/** Un mes del resumen — M11, RN-CON-07. */
export interface Mes {
  /** `YYYY-MM`. */
  mes: string
  totales: Extracto['totales']
  porTipo: Record<TipoDeMovimientoDePlata, string>
}

/**
 * Una fila de `GET /reportes/ventas-por-producto?desde&hasta`.
 *
 * Lo que el extracto no puede contestar: cuántas UNIDADES salieron. El extracto
 * dice cuánta plata entró, y un mes que creció 14 % creció por volumen o por
 * precio — con el monto solo, las dos conclusiones se ven idénticas.
 *
 * `monto` es `precioFinal × cantidad` sumado, no la columna pelada: `precioFinal`
 * es el precio UNITARIO. Lo calcula `api/`, que es donde vive la regla.
 *
 * Viene ordenado por `unidades` descendente, con desempate por `codigo`. El
 * orden es parte del contrato: la pantalla no tiene que volver a ordenar, y si
 * lo hiciera con su propio criterio habría dos respuestas para «qué vendo más».
 *
 * Un producto sin ventas en el rango NO viene — al revés que `Mes`, que trae los
 * meses vacíos en cero.
 */
export interface ProductoVendido {
  productoId: string
  codigo: string
  nombre: string
  unidades: number
  monto: string
}

/**
 * Los lotes de un producto, con el umbral que decide cuál «vence pronto».
 *
 * El umbral viaja con el dato porque configurarlo es de `admin` pero mirarlo es
 * de quien ve stock: el `pos` no tiene `configuracion:ver`, y aun así la
 * pantalla tiene que pintar bien.
 */
export interface LotesDeProducto {
  lotes: LoteConSaldo[]
  diasDeAvisoDeVencimiento: number
}

/**
 * Un umbral de alerta — M12.
 *
 * La etiqueta, la ayuda y los límites viajan con el valor para que la pantalla
 * no los copie: un parámetro nuevo aparece en la administración con solo
 * agregarlo en una migración.
 */
export interface Parametro {
  clave: string
  valor: number
  minimo: number
  maximo: number
  etiqueta: string
  ayuda: string
  unidad: string
  actualizadoEn: string
}

/** Un departamento del catálogo del DANE — M14. */
export interface Departamento {
  /** Código DANE de dos dígitos. */
  codigo: string
  nombre: string
}

/** Un municipio del catálogo del DANE, con sus coordenadas — M14. */
export interface Municipio {
  codigo: string
  departamento: string
  nombre: string
  /** Del DANE: sirve para centrar el mapa en el municipio elegido. */
  lat: number
  lng: number
}

/**
 * Un teléfono del cliente, listo para llamar o escribir — M15.
 *
 * `whatsapp` viene ARMADO desde `api`, y en `null` cuando ese número no lo
 * tiene. Es el mismo criterio que `legible` en las direcciones: la regla que
 * decide qué es un celular vive de un solo lado, porque si cada pantalla la
 * escribiera, en tres meses habría tres y dos estarían mal.
 */
export interface TelefonoParaLlamar {
  numero: string
  etiqueta: string | null
  /** Los dígitos para `wa.me`, o `null` si es un fijo. */
  whatsapp: string | null
}

/**
 * Una DIRECCIÓN que hace días que no recibe agua — M15.
 *
 * ── Por qué la fila es la dirección y no el cliente ─────────────────────────
 *
 * El agua no se entrega a un cliente: se entrega a una puerta. Un cliente con
 * casa y local tiene dos relojes, y la cuenta por cliente mostraba el más
 * reciente — así que el local podía llevar veinte días seco detrás de una casa
 * que pidió ayer. Un cliente con dos direcciones aparece dos veces.
 *
 * `urgencia` la decide `api` comparando contra los parámetros, no la pantalla.
 * Si el umbral viviera acá, cambiarlo desde administración no movería nada.
 *
 * `direccion` viene ya legible desde `api` — es el mismo criterio que
 * `whatsapp`: la regla de formato vive de un solo lado.
 */
export interface DireccionALlamar {
  clienteId: string
  nombre: string
  /**
   * Cómo lo conocen, cuando no es por su nombre — RN-CLI-17.
   *
   * La lista no lo pinta: lo BUSCA. Quien se sienta a marcar se acuerda de «La
   * Flaca», y en `nombre` ese apodo no está, porque esa columna la genera la
   * base concatenando nombres y apellidos (ADR-0006).
   */
  apodo: string | null
  /** `null` cuando el cliente se registró sin documento — RN-CLI-20. */
  documento: string | null
  /** `null` cuando el cliente no tiene ninguna dirección activa cargada. */
  direccionId: string | null
  /** Cómo la llama la operación: «la casa», «el local». */
  etiqueta: string | null
  direccion: string | null
  diasSinComprar: number
  /**
   * En qué franja cae esta dirección.
   *
   * `al-dia` existe porque la lista dejó de ser solo «a quién llamar» y pasó a
   * ser el padrón completo: quien compró hace dos días también aparece, en
   * verde. Los umbrales siguen siendo parámetros y siguen decidiendo el corte —
   * lo que dejaron de decidir es quién entra.
   */
  urgencia: 'al-dia' | 'aviso' | 'urgente'
  /**
   * La venta que fijó este reloj no registró a qué dirección se entregó.
   *
   * Pasa con todo lo anterior a la migración 0022. Esas ventas cuentan para
   * todas las direcciones del cliente y la marca viaja para poder encontrarlas
   * y corregirlas a mano. Se apaga sola: cada venta nueva registra su
   * dirección.
   */
  ventaSinDireccion: boolean
  /**
   * La venta que fijó este reloj — la más reciente que cuenta para esta fila.
   *
   * Es sobre la que se actúa: el lápiz de la fila le asigna una de las
   * direcciones del cliente, corrigiéndola. Sin el id, la fila sabría que hay
   * algo que arreglar y no cuál.
   */
  ventaId: string
  /**
   * Cuántas ventas hay detrás de esta fila.
   *
   * Solo importa cuando `ventaSinDireccion` es `true`: ahí la fila no es una
   * puerta esperando agua, sino un montón de ventas que no dicen dónde se
   * entregaron. Lo que hay que ver es cuántas faltan — un número que BAJA
   * mientras se trabaja, en vez de los días de la más reciente, que subían.
   */
  cuantasVentas: number
  /**
   * Desde cuándo alguien sacó esta fila de la lista a mano — RN-CLI-18.
   *
   * `null` en la lista normal: las ocultas no están ahí. Tiene valor solo
   * cuando se piden con `?ocultas=1`, y es lo que deja decidir si devolverla.
   */
  ocultadaEn: string | null
  telefonos: TelefonoParaLlamar[]
}

/**
 * Los dos canales de seguimiento — M15.
 *
 * Un botellón de 20 L se acaba en una semana; una paca de 80 bolsas no se
 * consume con el mismo reloj. Un contador solo los mezclaba y no servía para
 * ninguno: el botellón de hace tres días tapaba la paca de hace veinte.
 *
 * `otros` es «todo lo que no es una recarga de botellón», no «pacas». El día
 * que entre una presentación nueva cae ahí sin que nadie toque este archivo.
 */
export interface SeguimientosALlamar {
  botellones: DireccionALlamar[]
  otros: DireccionALlamar[]
  /**
   * Cuántas filas sacó alguien a mano de cada canal — RN-CLI-18.
   *
   * La pantalla decide con esto si ofrecer «mostrar clientes ocultos». Un botón
   * que aparece siempre, y que la mitad de los días no tiene nada que mostrar,
   * es ruido en una cabecera que se lee de reojo.
   */
  ocultas: { botellones: number; otros: number }
}

// ── Gastos y tesorería — M17 ─────────────────────────────────────────────────

/**
 * Qué se pagó — el espejo de `tipo_de_egreso` en `api/`.
 *
 * Es un HECHO operacional, no una clasificación contable: «es costo, gasto o
 * activo fijo» vive en `clasificacion` y nace en `null` (RN-GAS-06).
 *
 * No hay `insumo`, `base` ni `botellon`: esos entran por una compra a proveedor,
 * que mueve el inventario en la misma transacción. Si se pudieran registrar
 * también como gasto, el mes se contaría dos veces (RN-GAS-07).
 */
export type TipoDeEgreso =
  | 'energia'
  | 'acueducto'
  | 'gas'
  | 'internet'
  | 'arriendo'
  | 'nomina'
  | 'software'
  | 'servicio'
  | 'repuesto'
  | 'mantenimiento'
  | 'litografia'
  | 'impuesto'
  | 'equipo'
  | 'mueble'
  | 'transporte'
  | 'comision_bancaria'
  /** La plata que vuelve al cliente por una devolución — RN-GAS-22. */
  | 'devolucion_a_cliente'
  | 'otro'

/** De dónde vino la plata que entró — espejo de `tipo_de_ingreso`. */
export type TipoDeIngreso =
  | 'aporte_socio'
  | 'prestamo'
  | 'recaudo_de_ventas'
  | 'devolucion_de_proveedor'
  | 'otro'

export type TipoDeCuentaDeDinero = 'caja_menor' | 'caja_mayor' | 'banco'

/**
 * Los tipos del libro. Los traslados escriben dos patas; un conteo aprobado
 * escribe un `sobrante_de_conteo` o un `faltante_de_conteo` (D4).
 */
export type TipoDeMovimientoDeDinero =
  | 'saldo_inicial'
  | 'ingreso'
  | 'egreso'
  | 'traslado_salida'
  | 'traslado_entrada'
  | 'sobrante_de_conteo'
  | 'faltante_de_conteo'

/**
 * Una cuenta con su saldo.
 *
 * El saldo viaja JUNTO con la cuenta y no en otro endpoint, porque son el mismo
 * dato: dos llamadas dejarían la pantalla capaz de pintar un saldo de una carga
 * vieja al lado de una cuenta de la nueva.
 */
/**
 * La caja del día — RN-GAS-21. Espeja `GET /reportes/caja-del-dia`.
 *
 * Trae los dos lados del cierre a propósito: `vendido` cuenta documentos (base
 * devengo) y `entro` cuenta plata (base caja). No son el mismo número — una
 * venta a crédito suma al primero y no al segundo.
 */
export interface CajaDelDia {
  /** `YYYY-MM-DD`, el día de la planta. */
  dia: string
  vendido: {
    total: string
    enEfectivo: string
    porTransferencia: string
    aCredito: string
  }
  entro: {
    total: string
    /** Lo que entró por ventas cobradas en el acto ese día. */
    deVentasDelDia: string
    /** Lo que entró por abonos de créditos anteriores. */
    deAbonosDeCreditos: string
    /** Solo las cuentas que recibieron algo, de mayor a menor. */
    porCuenta: { cuentaId: string; nombre: string; tipo: TipoDeCuentaDeDinero; monto: string }[]
  }
  /**
   * Si lo vendido en efectivo y por transferencia es exactamente lo que entró
   * por ventas del día. `false` delata una venta cobrada sin su movimiento — y
   * es lo esperado en días anteriores al 15-dic-2026, que no tienen recaudo.
   */
  cuadra: boolean
}

export interface CuentaConSaldo {
  id: string
  nombre: string
  tipo: TipoDeCuentaDeDinero
  banco: string | null
  numero: string | null
  tipoDeCuentaBancaria: 'ahorros' | 'corriente' | null
  activa: boolean
  createdAt: string
  /** `SUM(efecto)` sobre el libro. No existe como columna — RN-GAS-01. */
  saldo: string
}

/** Una fila del libro de dinero, con el nombre de la cuenta ya resuelto. */
export interface MovimientoDeDinero {
  id: string
  cuentaId: string
  cuenta: string
  tipo: TipoDeMovimientoDeDinero
  /** Siempre positivo. El signo lo pone `efecto` desde el tipo — RN-GAS-02. */
  monto: string
  /** Cuánto movió el saldo, con signo. Cero si está anulado. */
  efecto: string
  /** Cuándo OCURRIÓ, que no es cuándo se registró — RN-GAS-08. */
  ocurridoEl: string
  concepto: string
  tipoDeEgreso: TipoDeEgreso | null
  tipoDeIngreso: TipoDeIngreso | null
  proveedor: string | null
  beneficiario: string | null
  numeroDeFactura: string | null
  /** Agrupa las dos patas de un traslado. `null` si no es un traslado — S2. */
  trasladoId: string | null
  /** La cuenta del otro lado del traslado. `null` si no es un traslado. */
  cuentaContraparteId: string | null
  anulado: boolean
  motivoAnulacion: string | null
  /**
   * Si tiene un comprobante adjunto — S4, D5. Opcional porque un `api/`
   * anterior al tramo 2 no lo manda: ausente se lee como «sin comprobante».
   */
  tieneComprobante?: boolean
  createdAt: string
}

/**
 * Un egreso vigente con el mismo número de factura — lo que trae el 409
 * `FACTURA_REPETIDA` de `POST /gastos/egresos` (S4, D5). Avisa, no bloquea.
 */
export interface CoincidenciaDeFactura {
  id: string
  ocurridoEl: string
  monto: string
  /** El nombre de la cuenta, no su id. */
  cuenta: string
  tipoDeEgreso: TipoDeEgreso
}

/**
 * Lo que devuelve `POST /gastos/traslados` y su anulación: el id y las dos
 * patas. Las patas son las filas de la base, sin el nombre de la cuenta ni el
 * `efecto` que sí trae el libro — por eso no son `MovimientoDeDinero`.
 */
export interface Traslado {
  trasladoId: string
  salida: { id: string; cuentaId: string; monto: string }
  entrada: { id: string; cuentaId: string; monto: string }
}

/**
 * Cómo quedó un conteo — espejo de `estado` en la tabla `conteos de caja` (D4).
 *
 * `cuadrado` nace resuelto: lo contado es lo del libro y no hay nada que
 * ajustar. Cualquier diferencia nace `pendiente` y solo el admin la pasa a
 * `aprobado` (escribe el ajuste) o `rechazado` (el libro no cambia).
 */
export type EstadoDeConteoDeCaja = 'cuadrado' | 'pendiente' | 'aprobado' | 'rechazado'

/**
 * Un conteo de caja — S3, D4. Lo que devuelven `GET /conteos-de-caja` y sus `POST`.
 *
 * `saldoDelLibro` es la FOTO del libro al momento de contar, no el saldo de
 * hoy: el libro sigue moviéndose y la diferencia tiene que poder releerse.
 */
export interface ConteoDeCaja {
  id: string
  cuentaId: string
  /** El nombre de la caja, ya resuelto por `api/`. */
  cuenta: string
  contado: string
  saldoDelLibro: string
  /** `contado − saldoDelLibro`, con signo: positivo sobra, negativo falta. */
  diferencia: string
  estado: EstadoDeConteoDeCaja
  /** Obligatorio cuando la diferencia no es cero. */
  motivo: string | null
  contadoPor: string
  contadoPorNombre: string | null
  ocurridoEl: string
  createdAt: string
  resueltoPor: string | null
  resueltoPorNombre: string | null
  resueltoEl: string | null
  notaDeResolucion: string | null
  /** El ajuste que escribió la aprobación. `null` hasta aprobar. */
  movimientoId: string | null
}

/** En qué se gastó la plata del período. */
export interface GastoPorTipo {
  tipoDeEgreso: TipoDeEgreso
  total: string
  cuantos: number
}
