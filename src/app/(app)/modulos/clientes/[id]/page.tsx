import { ArrowLeft, MapPin } from 'lucide-react'
import { EditarDireccion } from '@/components/clientes/editar-direccion'
import { EditarNombre } from '@/components/clientes/editar-nombre'
import Link from 'next/link'
import { BotonDeDireccion } from '@/components/clientes/boton-de-direccion'
import { PestanasDeVentas, pestanaDesde } from '@/components/ventas/pestanas-de-ventas'
import {
  TelefonosDelCliente,
  CambiarEstado,
  ConfigurarCredito,
  VerificarDocumento,
} from '@/components/clientes/acciones-de-cliente'
import { nivelDeVerificacion } from '@/components/clientes/tarjetas-de-clientes'
import { Cifra } from '@/components/stock/cifra'
import { ListaDeAbonos, RegistrarAbono } from '@/components/ventas/abonos'
import { UltimasVentas } from '@/components/ventas/ultimas-ventas'
import { Estado } from '@/components/ui/estado'
import { apiServerFetch, getServerUser } from '@/lib/api-server'
import type {
  CuentaConSaldo,
  Departamento,
  Municipio,
  Base,
  DeudaDeCliente,
  FichaDeCliente,
  MetodoDeVerificacion,
  Producto,
  ResumenDeStock,
  VentaDelListado,
} from '@/lib/api-types'
import { fechaEnLaPlanta } from '@/lib/hora-de-la-planta'
import { siPuedeVerlo } from '@/lib/permiso-opcional'

/** Qué significa cada método, en palabras — RN-CLI-14. */
const METODO: Record<MetodoDeVerificacion, string> = {
  seller_manual: 'cotejado en la calle por quien vende',
  pos_manual: 'cotejado en el mostrador',
  admin_oficial: 'ratificado contra documento oficial',
}

/**
 * La ficha de un cliente.
 *
 * ── Las cuatro cuentas, y de dónde sale cada una ────────────────────────────
 *
 * RN-CLI-06 dice que un cliente tiene cuatro cuentas que no se mezclan: deuda,
 * botellones, bases y cargos pendientes.
 *
 * Las de ACTIVOS —bases y botellones— viajan con la ficha, contadas. Las de
 * PLATA —deuda y cargos— se piden aparte a `/clientes/:id/deuda`, que exige
 * `cobros:ver`: la ficha exige `clientes:ver`, y mezclarlas serviría plata bajo
 * un permiso que no la autoriza (RN-ACC-02). Por eso `cartera` se trae con su
 * propio `siPuedeVerlo` más abajo y puede venir en `null` por permisos — que es
 * distinto de «no hay dato».
 *
 * Hasta el 10-oct-2026 las cuatro llegaban en `null` con una nota que decía que
 * M6 y M7 no existían. Ya existían, y ese `null` llegaba hasta el modal de
 * desactivar, que afirmaba «no tiene bases ni botellones» siempre.
 */
export default async function FichaDeClientePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<{ tab?: string }>
}) {
  const { id } = await params
  const sp = searchParams ? await searchParams : undefined
  const tab = pestanaDesde(sp?.tab)

  /*
   * ── La deuda se pide aparte, y puede no venir ────────────────────────────
   *
   * Vive bajo `cobros:ver` y no bajo `clientes:ver`: es información de cartera,
   * y quien ve un cliente no necesariamente ve lo que debe. El 403 decide, como
   * en el tablero — sin copiar la matriz acá.
   *
   * Las dos van en paralelo: son independientes y encadenarlas sumaría una
   * espera sin ganar nada.
   */
  const [
    cliente,
    cartera,
    botellones,
    ventas,
    productos,
    stock,
    cuentas,
    departamentos,
    municipios,
    usuario,
  ] = await Promise.all([
    apiServerFetch<FichaDeCliente>(`/clientes/${id}`),
    siPuedeVerlo(apiServerFetch<DeudaDeCliente>(`/clientes/${id}/deuda`)),
    siPuedeVerlo(apiServerFetch<{ enPoderDelCliente: number }>(`/clientes/${id}/botellones`)),
    /*
     * Las ventas las recorta `api/` con `?clienteId`, no esta página.
     *
     * Traer `/ventas` entero y filtrar acá dejaría la ficha mintiendo en
     * silencio: lo que llega son las cien últimas del NEGOCIO, y un cliente que
     * compró la semana pasada aparecería sin una sola compra.
     *
     * Y va bajo `siPuedeVerlo` por lo mismo que la deuda: quien ve un cliente
     * no necesariamente ve las ventas. El 403 decide; la matriz no se copia acá.
     */
    siPuedeVerlo(apiServerFetch<VentaDelListado[]>(`/ventas?clienteId=${id}`)),
    /*
     * El catálogo del DANE baja por props, no se pide desde el navegador: son
     * 10 KB comprimidos y así el formulario filtra sin esperar un viaje —y sin
     * un `fetch()` en el cliente, que el patrón BFF prohíbe (ADR-0002).
     */
    /*
     * ── El catálogo y el stock, para poder corregir desde acá — RN-VEN-16 ───
     *
     * Una venta mal cargada se descubre casi siempre en la ficha del cliente:
     * es donde alguien mira la cuenta y dice «esto no lo compró». Obligar a ir
     * hasta la pantalla de Ventas a buscar esa misma venta entre las cien
     * últimas del negocio es pedirle a quien ya la tiene enfrente que la
     * encuentre de nuevo — y ahí es donde se corrige la equivocada.
     *
     * Van bajo `siPuedeVerlo` porque un `contador` ve la ficha en modo lectura:
     * sin productos ni stock, la lista no dibuja ninguna acción, que es
     * exactamente lo que corresponde.
     */
    siPuedeVerlo(apiServerFetch<Producto[]>('/productos')),
    siPuedeVerlo(apiServerFetch<ResumenDeStock[]>('/stock')),
    /*
     * A qué cuenta entró la plata — RN-GAS-21. La usan el abono por
     * transferencia y la corrección de una venta. Bajo `siPuedeVerlo` porque no
     * todos los roles ven las cuentas, y en ese caso las dos pantallas lo dicen
     * en vez de dejar rebotar un 422 en `api/`.
     */
    siPuedeVerlo(apiServerFetch<CuentaConSaldo[]>('/cuentas')),
    apiServerFetch<Departamento[]>('/geografia/departamentos'),
    apiServerFetch<Municipio[]>('/geografia/municipios'),
    getServerUser(),
  ])
  const nivel = nivelDeVerificacion(cliente)

  /*
   * ── Quién puede abonar, según los permisos que `api/` ya resolvió ─────────
   *
   * No es `siPuedeVerlo`: ese probe necesita un GET que devuelva 403, y acá lo
   * que se pregunta es si alguien puede ESCRIBIR. `permisos` viene listo de
   * `GET /auth/me` justamente para esto, y no es copiar la matriz: es leer lo
   * que allá se decidió.
   *
   * El `contador` ve la cartera y no la mueve (`readonly` en la matriz). Sin
   * esto vería un botón que le devuelve 403 — y esconderlo sigue siendo
   * cosmética: la barrera es `requirePermission('cobros', 'registrar')`.
   */
  const puedeAbonar = usuario?.permisos.includes('cobros:registrar') ?? false

  /*
   * Las bases cuelgan de la DIRECCIÓN, no del cliente (`RN-BAS-03`), así que hay
   * que preguntarle a cada una. Van en paralelo entre sí; son independientes.
   *
   * Esa granularidad no es un detalle de implementación: una base hay que ir a
   * buscarla a un lugar concreto, y sin saber a cuál el préstamo deja de ser
   * reclamable.
   */
  const basesPorDireccion = await Promise.all(
    cliente.direcciones.map(async (direccion) => ({
      direccion,
      bases: (await siPuedeVerlo(apiServerFetch<Base[]>(`/direcciones/${direccion.id}/bases`))) ?? [],
    })),
  )
  /*
   * Los stickers van chatos en la cuenta de «Bases prestadas», no la cantidad:
   * es lo que el operario mira para ir a buscar una base concreta. La lista
   * completa con su dirección y estado sigue abajo, en su sección — RN-BAS-03.
   */
  const stickersDeBases = basesPorDireccion.flatMap((d) => d.bases.map((b) => b.idSticker))

  return (
    <div className="grid gap-6">
      <div>
        <Link
          href="/modulos/clientes"
          className="inline-flex items-center gap-1.5 text-[14px] text-secundario hover:text-principal"
        >
          <ArrowLeft aria-hidden className="size-4" />
          Clientes
        </Link>
      </div>

      <header className="grid gap-3">
        {/*
          El título es el NOMBRE y su acción, y nada más.

          El estado de verificación estaba acá y se mudó abajo, junto al
          documento: lo que se verifica es el DOCUMENTO (RN-CLI-14), no el
          nombre. Al lado del nombre se leía como si dijera algo sobre la
          persona —«esta señora no está verificada»— cuando lo que dice es que
          nadie tuvo esa cédula a la vista. Puesto al lado del número, la
          etiqueta califica lo que de verdad califica.
        */}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="aq-titulo-pantalla text-principal">{cliente.nombre}</h1>

          {/*
            Corregir el nombre va ACÁ y no entre las secciones de abajo: se
            corrige lo que se está mirando, y lo que se está mirando es el
            título. Puesto al final de la ficha, entre crédito y dar de baja,
            habría que salir a buscarlo — y el dedazo se descubre justo al leer
            el nombre.

            No se esconde por permiso: ocultar un botón es cosmética, no control
            de acceso (RN-ACC-02). `PATCH /clientes/:id` pide `clientes:editar`
            y contesta 403, que es la barrera real; la acción traduce ese 403 a
            un mensaje.
          */}
          <EditarNombre cliente={cliente} />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/*
            Tres estados, no dos — RN-CLI-20.

            Acá había un ternario binario: `=== 'CC' ? 'Cédula' : 'NIT'`. Desde
            que el documento es opcional, un cliente sin documento caía en la
            rama del NIT y la ficha decía que tenía uno. Un dato inventado por
            la forma de un `if`, que es la peor clase: nadie sospecha de la
            pantalla.

            El caso sin documento se DICE, y dice además qué se pierde. Callarlo
            haría ver la ficha igual de completa que la de alguien identificado.
          */}
          {cliente.tipoDocumento ? (
            <p className="aq-bajada text-secundario">
              {cliente.tipoDocumento === 'CC' ? 'Cédula' : 'NIT'}{' '}
              <Cifra>{cliente.documento}</Cifra>
              {cliente.tipoDocumento === 'NIT' ? (
                <span className="ml-2 text-[13px] text-tenue">
                  — el dígito después del guion lo calcula el sistema, no se guarda
                </span>
              ) : null}
            </p>
          ) : (
            <p className="aq-bajada text-tenue">
              Sin documento
              <span className="ml-2 text-[13px]">
                — se puede agregar después; hasta entonces no se puede verificar ni
                habilitarle crédito
              </span>
            </p>
          )}

          <Estado tono={nivel}>
            {cliente.verificacionEstado === 'verificado' ? 'Verificado' : 'Sin verificar'}
          </Estado>
        </div>

        {cliente.verificacionEstado === 'verificado' && cliente.verificacionMetodo ? (
          <p className="text-[13px] text-tenue">
            {METODO[cliente.verificacionMetodo]}
            {cliente.verificadoEn
              ? ` el ${fechaEnLaPlanta(cliente.verificadoEn)}`
              : ''}
            . Alguien respondió por este dato.
          </p>
        ) : null}
      </header>

      <section className="aq-tarjeta grid gap-4 p-5">
        <div>
          <h2 className="aq-titulo-tarjeta text-principal">Las cuatro cuentas</h2>
          <p className="mt-1 text-[13px] text-tenue">
            No se mezclan: un cliente puede estar al día con la plata y deberle quince
            botellones.
          </p>
        </div>

        <dl className="grid gap-4 sm:grid-cols-4">
          {/*
            La deuda YA tiene de dónde salir: es la primera de las cuatro que
            M6 llenó. Las otras tres siguen esperando a M7.

            Se muestra en pesos y no como una cantidad suelta: es plata, y una
            cifra sin `$` al lado de tres cifras de unidades se lee como
            unidades.
          */}
          <Cuenta
            termino="Deuda"
            valor={cartera ? `$${Number(cartera.deuda).toLocaleString('es-CO')}` : null}
            desde="ventas a crédito menos cobros"
            alerta={cartera !== null && Number(cartera.deuda) > 0}
          />
          {/*
            Los tres que M5 dejó en «sin registrar todavía». M7 los llenó, y cada
            uno viene de un lugar distinto a propósito: los botellones se cuentan
            por CLIENTE porque son fungibles; las bases por DIRECCIÓN porque hay
            que ir a buscarlas.
          */}
          <Cuenta
            termino="Botellones"
            valor={botellones?.enPoderDelCliente ?? null}
            desde="entregas menos retornos"
          />
          <Cuenta
            termino="Bases prestadas"
            valor={
              cliente.direcciones.length === 0
                ? null
                : stickersDeBases.length === 0
                  ? '—'
                  : stickersDeBases.join(', ')
            }
            desde="préstamos por dirección"
          />
          <Cuenta
            termino="Cargos pendientes"
            valor={
              cartera ? `$${Number(cartera.cargosPendientes).toLocaleString('es-CO')}` : null
            }
            desde="daños a una base"
            alerta={cartera !== null && Number(cartera.cargosPendientes) > 0}
          />
        </dl>
      </section>

      {/*
        ── Los abonos, pegados a la deuda ────────────────────────────────────

        Va INMEDIATAMENTE después de las cuatro cuentas y no abajo con el resto
        de las acciones: el abono es lo único de esta pantalla que cambia el
        número de arriba. Separarlos obliga a bajar, registrar, y volver a subir
        para comprobar que la deuda se movió.

        La sección entera cuelga de `cartera`: sin `cobros:ver` no llegó ni la
        deuda ni el libro de abonos, y dibujar un formulario para mover un saldo
        que la pantalla no puede mostrar sería pedir a ciegas.
      */}
      {cartera !== null ? (
        <section className="aq-tarjeta grid gap-4 p-5">
          <div>
            <h2 className="aq-titulo-tarjeta text-principal">Abonos a la deuda</h2>
            <p className="mt-1 text-[13px] text-tenue">
              Cada abono es un documento aparte: no se edita ni se borra. Es lo que hace
              que la deuda de arriba se pueda reconstruir sumando.
            </p>
          </div>

          {puedeAbonar ? (
            <RegistrarAbono
              cliente={{ id: cliente.id, nombre: cliente.nombre }}
              deuda={cartera.deuda}
              cuentas={cuentas ?? []}
            />
          ) : (
            <p className="text-[14px] text-secundario">
              Usted puede consultar la cartera, pero no registrar abonos. Quien cobra los
              carga desde acá.
            </p>
          )}

          <ListaDeAbonos cobros={cartera.cobros} />
        </section>
      ) : null}

      {/*
        Los teléfonos van ANTES de las direcciones: la pregunta más frecuente
        sobre un cliente abierto es «¿cómo lo llamo?», no «¿dónde vive?». Quien
        entra desde la cartera viene justamente a eso.
      */}
      <section className="aq-tarjeta grid gap-4 p-5">
        <div>
          <h2 className="aq-titulo-tarjeta text-principal">Teléfonos</h2>
          <p className="mt-1 text-[13px] text-tenue">
            Toque un número para llamar. Uno por cada persona que atiende: el dueño y el local
            no son el mismo contacto.
          </p>
        </div>

        <TelefonosDelCliente clienteId={cliente.id} telefonos={cliente.telefonos} />
      </section>

      <section className="aq-tarjeta grid gap-4 p-5">
        <div>
          <h2 className="aq-titulo-tarjeta text-principal">Direcciones</h2>
          <p className="mt-1 text-[13px] text-tenue">
            Cada base prestada se asigna a una dirección concreta. Sin eso, el préstamo
            deja de ser reclamable.
          </p>
        </div>

        {cliente.direcciones.length > 0 ? (
          <ul className="grid gap-2">
            {cliente.direcciones.map((d) => (
              <li key={d.id} className="flex items-start gap-2.5 rounded-lg border border-sutil p-3">
                <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-icono" />
                <div className="min-w-0 flex-1">
                  {/*
                    La dirección entera es el objetivo del toque, no un ícono al
                    costado: un lápiz de dieciséis píxeles se falla con el pulgar,
                    y esto se usa desde un celular al lado de una llenadora.

                    `legible` la arma `api`: la nomenclatura se compone en un
                    solo lugar.
                  */}
                  <EditarDireccion
                    clienteId={cliente.id}
                    direccion={d}
                    departamentos={departamentos}
                    municipios={municipios}
                  />

                  {/*
                    Las bases van DEBAJO de su dirección y no en una lista
                    aparte. Es lo que hace reclamable el préstamo: la pregunta
                    que el operario se hace es «¿a cuál de sus tres locales voy a
                    buscar la 0913?».
                  */}
                  {(basesPorDireccion.find((b) => b.direccion.id === d.id)?.bases ?? []).map(
                    (base) => (
                      <p key={base.id} className="mt-1.5 flex items-center gap-2 text-[13px]">
                        <Cifra tono={base.estado === 'danada' ? 'alerta' : 'secundario'}>
                          {base.idSticker}
                        </Cifra>
                        <span className="text-tenue">
                          {base.estado === 'danada' ? 'base dañada, con recargo' : 'base prestada'}
                        </span>
                      </p>
                    ),
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[14px] text-tenue">Todavía no tiene direcciones cargadas.</p>
        )}

        {/*
          El formulario va detrás del botón y no desplegado bajo la lista.

          Son doce campos, y esta ficha se abre para MIRAR: cuánto debe, a qué
          número llamarlo, a cuál de sus locales ir a buscar la 0913. Un
          formulario largo entre esos datos empuja el resto fuera de la
          pantalla — y esto se usa desde un celular al lado de una llenadora.
        */}
        <BotonDeDireccion
          clienteId={cliente.id}
          departamentos={departamentos}
          municipios={municipios}
        />
      </section>

      {/*
        Las ventas van DESPUÉS de teléfonos y direcciones, y antes de las
        acciones —verificar, crédito, dar de baja—. Es el último bloque que se
        lee y el primero que se consulta cuando la deuda de arriba no cuadra:
        «¿de dónde salen estos $80.000?» se contesta mirando qué se llevó.

        Debajo de «Dar de baja» obligaría a pasar por un botón destructivo para
        llegar a un dato que solo se mira.
      */}
      {ventas !== null ? (
        <section className="grid gap-3">
          <div>
            <h2 className="aq-titulo-tarjeta text-principal">Últimas ventas</h2>
            <p className="mt-1 text-[13px] text-tenue">
              Solo las de este cliente, de la más reciente a la más vieja. Las de mostrador —las
              que nadie firmó— no aparecen acá: no son de nadie.
            </p>
          </div>

          {(() => {
            /*
             * El endpoint ya recortó por `?clienteId` y filtró las
             * `estado='corregida'`. Lo que queda es `confirmada` o
             * `anulada`, y el split es trivial.
             */
            const vigentes = ventas.filter((v) => v.estado === 'confirmada')
            const anuladas = ventas.filter((v) => v.estado === 'anulada')
            const mostradas = tab === 'anuladas' ? anuladas : vigentes

            return (
              <>
                <PestanasDeVentas
                  tab={tab}
                  conteos={{ vigentes: vigentes.length, anuladas: anuladas.length }}
                  basePath={`/modulos/clientes/${id}`}
                />

                <UltimasVentas
                  ventas={mostradas}
                  desde="la-ficha-del-cliente"
                  {...(productos && stock && {
                    productos: productos.filter((p) => p.activo),
                    stock,
                    cuentas: cuentas ?? [],
                  })}
                />
              </>
            )
          })()}
        </section>
      ) : null}

      {cliente.verificacionEstado !== 'verificado' ? (
        <section className="aq-tarjeta grid gap-4 p-5">
          <h2 className="aq-titulo-tarjeta text-principal">Verificar el documento</h2>
          <VerificarDocumento cliente={cliente} />
        </section>
      ) : null}

      <section className="aq-tarjeta grid gap-4 p-5">
        <h2 className="aq-titulo-tarjeta text-principal">Crédito</h2>
        <ConfigurarCredito cliente={cliente} />
      </section>

      <section className="aq-tarjeta grid gap-4 p-5">
        <h2 className="aq-titulo-tarjeta text-principal">
          {cliente.activo ? 'Dar de baja' : 'Reactivar'}
        </h2>
        <CambiarEstado cliente={cliente} />
      </section>
    </div>
  )
}

/**
 * Una de las cuatro cuentas.
 *
 * Con `null` dice de dónde saldría el número cuando exista el módulo. Es más
 * útil que un guion: explica por qué está vacío en vez de dejarlo como un hueco.
 */
function Cuenta({
  termino,
  valor,
  desde,
  alerta = false,
}: {
  termino: string
  /** Ya formateado cuando es plata. `null` es «todavía no hay de dónde». */
  valor: number | string | null
  desde: string
  alerta?: boolean
}) {
  return (
    <div>
      <dt className="aq-micro text-tenue">{termino}</dt>
      <dd className="mt-1">
        {valor === null ? (
          <p className="text-[14px] text-tenue">Sin registrar todavía</p>
        ) : (
          <Cifra tamano="grande" tono={alerta ? 'alerta' : 'principal'}>
            {typeof valor === 'number' ? valor.toLocaleString('es-CO') : valor}
          </Cifra>
        )}
        <p className="mt-1 text-[13px] text-tenue">de {desde}</p>
      </dd>
    </div>
  )
}
