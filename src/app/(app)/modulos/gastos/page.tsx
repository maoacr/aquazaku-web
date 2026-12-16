import { redirect } from 'next/navigation'
import { ContarLaCaja } from '@/components/gastos/contar-la-caja'
import { ConteosDeCaja } from '@/components/gastos/conteos-de-caja'
import { Libro } from '@/components/gastos/libro'
import {
  CargarSaldoInicial,
  CrearCuentaBancaria,
  CuentasBancarias,
  RegistrarIngreso,
} from '@/components/gastos/otras-entradas'
import { PorTipo } from '@/components/gastos/por-tipo'
import { RegistrarGasto } from '@/components/gastos/registrar-gasto'
import { Saldos } from '@/components/gastos/saldos'
import { Trasladar } from '@/components/gastos/trasladar'
import { SelloDeHora } from '@/components/ui/sello-de-hora'
import { apiServerFetch, getServerUser } from '@/lib/api-server'
import type {
  CajaDelDia as DatosDeLaCaja,
  ConteoDeCaja,
  CuentaConSaldo,
  GastoPorTipo,
  MovimientoDeDinero,
  Proveedor,
} from '@/lib/api-types'
import { hoyEnLaPlanta } from '@/lib/hora-de-la-planta'
import { CajaDelDia } from '@/components/gastos/caja-del-dia'
import { siPuedeVerlo } from '@/lib/permiso-opcional'

/**
 * Gastos y tesorería — M17.
 *
 * ── El orden de la pantalla es el de la frecuencia ──────────────────────────
 *
 * Primero los saldos, porque la pregunta que trae a alguien acá es «¿cuánta
 * plata tengo?». Después registrar un gasto, que es lo que pasa todos los días.
 * Después en qué se fue la plata del mes, y el libro. Al final lo que se hace de
 * vez en cuando: un ingreso, el saldo inicial, una cuenta bancaria nueva.
 *
 * ── Qué NO está acá ─────────────────────────────────────────────────────────
 *
 * Los insumos, los botellones y las bases: esos entran por Proveedores, que
 * mueve el inventario en la misma transacción. Registrarlos también como gasto
 * contaría el mes dos veces, y por eso el tipo de gasto directamente no existe
 * en `api/` (RN-GAS-07).
 *
 * ── Qué ve cada rol (S5, D3) ───────────────────────────────────────────────────────
 *
 * Cada control se muestra por el PERMISO que exige su ruta en `api/`, tomado de
 * `/auth/me` —no por el nombre del rol—: así la pantalla no copia la matriz y
 * los roles se suman (RN-ACC-01). El `admin` lo ve todo; el `contador` solo
 * tiene `ver`, así que no ve ni un botón; el `pos` tiene `gastos:crear` y
 * registra pagos. Que el `pos` vea SOLO la caja menor no se decide acá: `api/`
 * ya le devuelve las cuentas, el libro y el por-tipo recortados (D1). El
 * `seller` no tiene nada de M17: `/cuentas` responde 403 y llega al error
 * boundary, como en las demás pantallas sin acceso.
 *
 * Ocultar es cosmética (RN-ACC-02): la barrera es el 403 de cada endpoint.
 *
 * Los conteos de caja (S3, D4) siguen la misma regla: `conteos_de_caja:crear` muestra el botón
 * de contar la caja (el `pos` solo recibe su caja menor), `conteos_de_caja:ver` la lista y
 * `conteos_de_caja:aprobar` —solo admin— los botones de aprobar y rechazar.
 *
 * Los comprobantes (S4, D5): «Ver comprobante» para todo el que ve el libro;
 * «Adjuntar comprobante» con `gastos:crear`, el mismo permiso del egreso.
 */
export default async function GastosPage() {
  /*
   * `hoyEnLaPlanta()` se resuelve en el SERVIDOR y viaja como prop.
   *
   * Los formularios lo usan para el `max` del calendario. Calculado en el
   * browser usaría la zona del dispositivo: un teléfono al este de Colombia
   * ofrecería mañana, `api/` lo rechazaría con un 422, y el mensaje hablaría de
   * una fecha futura que en la pantalla se veía como hoy.
   */
  const hoy = hoyEnLaPlanta()

  const [
    usuario,
    cuentas,
    movimientos,
    porTipo,
    proveedores,
    saldosIniciales,
    conteosDeCaja,
    cajaDelDia,
  ] = await Promise.all([
    getServerUser(),
    apiServerFetch<CuentaConSaldo[]>('/cuentas?incluirInactivas=si'),
    apiServerFetch<MovimientoDeDinero[]>('/gastos/movimientos?incluirAnulados=si'),
    apiServerFetch<GastoPorTipo[]>('/gastos/por-tipo'),
    /*
     * Los proveedores alimentan el «a quién» del gasto, y son opcionales: si
     * alguien llega acá sin permiso de verlos, la pantalla se arma igual con el
     * campo de nombre libre. `siPuedeVerlo` se traga el 403 para no copiar acá
     * la matriz de permisos — la copia empezaría a mentir el día que cambie.
     */
    siPuedeVerlo(apiServerFetch<Proveedor[]>('/proveedores')),
    /*
     * Qué cuentas ya tienen su saldo inicial.
     *
     * Sale del libro filtrado por tipo, no de un endpoint nuevo: el dato ya
     * está y un endpoint más sería una segunda forma de preguntar lo mismo. No
     * se deduce de «el saldo es cero»: una cuenta puede tenerlo cargado y haber
     * quedado en cero después de gastar todo.
     */
    apiServerFetch<MovimientoDeDinero[]>('/gastos/movimientos?tipo=saldo_inicial'),
    /*
     * Los conteos de caja, si el rol los puede ver. Igual que los proveedores: el 403
     * de `api/` decide, no una copia de la matriz.
     */
    siPuedeVerlo(apiServerFetch<ConteoDeCaja[]>('/conteos-de-caja')),
    /*
     * La caja del día — RN-GAS-21. Bajo `siPuedeVerlo` porque va con
     * `reportes:financieros`, que el `pos` no tiene: muestra la plata del
     * negocio entero y no solo su cajón. Sin permiso, la tarjeta no aparece.
     */
    siPuedeVerlo(apiServerFetch<DatosDeLaCaja>('/reportes/caja-del-dia')),
  ])

  if (!usuario) redirect('/login')

  const puede = (permiso: string) => usuario.permisos.includes(permiso)
  const puedePagar = puede('gastos:crear')
  const puedeRegistrar = puede('gastos:registrar')
  const puedeTrasladar = puede('gastos:trasladar')

  const conSaldoInicial = new Set(saldosIniciales.map((m) => m.cuentaId))
  const sinSaldoInicial = cuentas.filter((c) => !conSaldoInicial.has(c.id)).map((c) => c.id)

  const leidoEn = new Date()

  return (
    <div className="grid gap-6">
      <header className="grid gap-2">
        <h1 className="aq-titulo-pantalla text-principal">Gastos</h1>
        <p className="text-[15px] text-secundario">
          Dónde está la plata del negocio y en qué se va. Todo peso que entra o sale queda en el
          libro, y el saldo de cada cuenta es la suma de esas filas.
        </p>
      </header>

      {/*
        El botón de registrar va PEGADO a los saldos, no en una tarjeta aparte:
        la secuencia real es mirar cuánto hay y después pagar. Separarlos con una
        tarjeta de por medio rompe ese gesto.
      */}
      <section className="grid gap-3">
        <Saldos cuentas={cuentas} puedeCargarSaldoInicial={puedeRegistrar} />
        {puedePagar ? (
          <RegistrarGasto
            cuentas={cuentas}
            proveedores={proveedores ?? []}
            hoy={hoy}
            puedeCargarSaldoInicial={puedeRegistrar}
          />
        ) : null}
        {puedeTrasladar ? <Trasladar cuentas={cuentas} hoy={hoy} /> : null}
        {puede('conteos_de_caja:crear') ? <ContarLaCaja cuentas={cuentas} hoy={hoy} /> : null}
      </section>

      {/*
        Va DESPUÉS de los saldos y antes del libro: la secuencia del cierre es
        mirar cuánto hay, ver cómo cerró el día, y recién entonces bajar al
        detalle fila por fila. El libro contesta «qué pasó»; esto contesta «cómo
        cerró», que es la pregunta de las seis de la tarde.
      */}
      {cajaDelDia ? <CajaDelDia caja={cajaDelDia} /> : null}

      <section className="aq-tarjeta grid gap-3 p-5">
        <div>
          <h2 className="aq-titulo-tarjeta text-principal">En qué se fue la plata este mes</h2>
          <p className="mt-1 text-[13px] text-tenue">
            Desde el primero del mes hasta hoy, por la fecha en que se pagó. Los anulados no
            cuentan: nunca movieron plata.
          </p>
        </div>

        <PorTipo gastos={porTipo} />
      </section>

      <section className="grid gap-3">
        <h2 className="aq-micro text-tenue">
          {movimientos.length === 1 ? '1 movimiento' : `${movimientos.length} movimientos`}
        </h2>

        <Libro
          movimientos={movimientos}
          cuentas={cuentas}
          puedeAnular={puede('gastos:anular')}
          puedeAnularTraslados={puedeTrasladar}
          puedeAdjuntar={puedePagar}
        />
        <SelloDeHora leidoEn={leidoEn} />
      </section>

      {conteosDeCaja ? (
        <section className="grid gap-3">
          <div>
            <h2 className="aq-titulo-tarjeta text-principal">Conteos de caja</h2>
            <p className="mt-1 text-[13px] text-tenue">
              Lo que se contó en cada caja contra lo que decía el libro. Una diferencia no
              ajusta el libro hasta que un administrador la aprueba.
            </p>
          </div>

          <ConteosDeCaja conteosDeCaja={conteosDeCaja} puedeAprobar={puede('conteos_de_caja:aprobar')} />
        </section>
      ) : null}

      {puedeRegistrar ? (
        <>
          <RegistrarIngreso cuentas={cuentas} hoy={hoy} />
          <CargarSaldoInicial cuentas={cuentas} sinSaldoInicial={sinSaldoInicial} hoy={hoy} />
        </>
      ) : null}

      {/*
        La lista de bancarias existe para darlas de baja; los saldos ya se ven
        arriba. Sin ese permiso sería la misma tarjeta dos veces.
      */}
      {puede('cuentas:desactivar') ? <CuentasBancarias cuentas={cuentas} /> : null}

      {puede('cuentas:crear') ? <CrearCuentaBancaria /> : null}
    </div>
  )
}
