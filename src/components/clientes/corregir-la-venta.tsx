'use client'

import { Pencil } from 'lucide-react'
import { useState, useTransition } from 'react'
import { ventaParaCorregirAction } from '@/app/(app)/modulos/seguimientos/actions'
import { Modal } from '@/components/ui/modal'
import { Mostrador, correccionDesde } from '@/components/ventas/mostrador'
import type { CuentaConSaldo, Producto, ResumenDeStock, VentaDelListado } from '@/lib/api-types'

/**
 * Corregir desde Seguimientos la venta que fijó el reloj de una fila — M15.
 *
 * ── Es el MISMO modal de Ventas, no uno parecido ────────────────────────────
 *
 * Hubo una primera versión con un diálogo propio: un `<select>` de direcciones
 * y nada más. Parecía lo mínimo suficiente y era lo peor de los dos mundos.
 *
 * Reconstruía a mano el cuerpo de la corrección —ítems, precios, botellones,
 * la fecha del hecho— duplicando reglas que `correccionDesde` ya resuelve. Y
 * dejaba a quien abre el diálogo sin poder tocar nada más: si además del
 * domicilio faltaba corregir una cantidad, había que salir a Ventas, buscar la
 * venta y volver a empezar.
 *
 * Es la misma decisión que ya tomó `acciones-de-venta.tsx` cuando eligió montar
 * el mostrador entero en vez de un formulario de corrección aparte: quien
 * corrige necesita exactamente las mismas decisiones que quien cobró.
 *
 * ── Qué pasa por detrás, y por qué se dice ──────────────────────────────────
 *
 * Esto no edita la venta: la **corrige**. La base no deja lo primero — el
 * trigger `solo_anulacion_en_ventas` rechaza cualquier cambio que deje la venta
 * en `confirmada` (RN-VEN-02). Se anula la vieja y se registra una nueva con la
 * misma fecha.
 *
 * Que el stock por lote y el saldo de botellones queden idénticos está medido
 * en `api/src/modules/ventas/__tests__/asignar-direccion.test.ts`, no supuesto.
 *
 * ── El área táctil, no el ícono ─────────────────────────────────────────────
 *
 * `editar-direccion.tsx` dejó escrita la lección: «un lápiz de dieciséis
 * píxeles al costado se falla con el pulgar, y esto se usa desde un celular al
 * lado de una llenadora». Acá el lápiz se pidió explícitamente y en una tabla
 * densa no hay una fila entera que ofrecer —ya tiene el enlace a la ficha y los
 * de WhatsApp—, así que la respuesta es el relleno: el ícono mide 16 px y el
 * blanco clicable, 44.
 */
export function CorregirLaVenta({
  ventaId,
  nombre,
  sinDireccion,
  productos,
  stock,
  cuentas = [],
}: {
  ventaId: string
  nombre: string
  /** La venta no registró a qué dirección se entregó: el lápiz es lo que falta. */
  sinDireccion: boolean
  productos: Producto[]
  stock: ResumenDeStock[]
  /**
   * A qué cuenta puede entrar la plata — RN-GAS-10. Solo se usa con
   * transferencia; llega vacía cuando el rol no ve las cuentas.
   */
  cuentas?: CuentaConSaldo[]
}) {
  const [venta, setVenta] = useState<VentaDelListado | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [cargando, empezarACargar] = useTransition()

  /*
   * ── La venta se pide CADA vez que se abre ────────────────────────────────
   *
   * Hubo una versión que la cacheaba —`if (venta !== null) return`— para no
   * pedirla dos veces. Esa optimización produjo el peor bug de esta pantalla.
   *
   * La fila «sin dirección» agrupa TODAS las ventas viejas del cliente y
   * muestra la más reciente. Al corregir una, esa sale del grupo y la fila pasa
   * a apuntar a OTRA venta: cambia `ventaId`, pero la fila conserva su `key`,
   * así que React reusa esta misma instancia… con la venta anterior todavía
   * guardada en estado.
   *
   * El lápiz volvía a abrir la venta que se acababa de corregir, y la API
   * contestaba, con toda la razón: «esa venta ya fue corregida: lo que está
   * vigente es la venta que la reemplazó».
   *
   * Un viaje más cuando alguien decidió actuar no cuesta nada. Abrir la venta
   * equivocada cuesta una corrección que no se puede hacer y la sospecha de que
   * la pantalla miente. La caché se fue.
   *
   * Cargar la venta es además un EVENTO —alguien tocó el lápiz—, no una
   * sincronización: vive en el handler y no en un `useEffect`.
   */
  const abrir = () => {
    setAbierto(true)

    empezarACargar(async () => {
      setVenta(await ventaParaCorregirAction(ventaId))
    })
  }

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        aria-label={
          sinDireccion
            ? `Asignarle la dirección a la venta de ${nombre}`
            : `Corregir la venta de ${nombre}`
        }
        title={sinDireccion ? 'Asignarle la dirección a esta venta' : 'Corregir esta venta'}
        /*
         * `size-11` y no `p-2.5`: son los 44 px en las DOS direcciones.
         *
         * La regla global de `globals.css` le daba el alto —cubre `button`—
         * pero no el ancho, así que medido en el navegador este botón salía en
         * 36×44. Angosto para el pulgar, y 8 px más flaco que el enlace de
         * WhatsApp que ahora comparte celda con él: dos iconos de la misma
         * columna con cajas distintas se ven desparejos.
         */
        className="inline-flex size-11 items-center justify-center rounded text-tenue transition-colors hover:bg-elevada hover:text-principal"
      >
        <Pencil aria-hidden className="size-4" />
      </button>

      <Modal
        abierto={abierto}
        cerrar={() => setAbierto(false)}
        titulo={sinDireccion ? 'Asignarle la dirección a la venta' : 'Corregir la venta'}
      >
        {cargando || venta === null ? (
          <p className="py-6 text-center text-[13px] text-tenue">Buscando la venta…</p>
        ) : (
          <>
            {sinDireccion ? (
              <p className="mb-4 text-[13px] text-secundario">
                Esta venta se registró antes de que el sistema pidiera la dirección, así que su
                conteo de días es del cliente y no de una puerta. Elija a cuál se entregó — y de
                paso corrija cualquier otra cosa que haya quedado mal.
              </p>
            ) : null}

            {/*
              El MISMO mostrador, precargado, y llamado EXACTAMENTE como lo
              llama `acciones-de-venta.tsx`.

              Sin `enModal` y sin un `<div>` envolviéndolo, que es como estaba
              en la primera versión. `enModal` se DERIVA de que haya
              `correccion` —una corrección siempre ocurre dentro de un modal—
              así que pasarlo era ruido, y un envoltorio de más es una capa más
              donde el layout se puede desacomodar. Cuando un formulario ajeno
              se monta en otro lado, la llamada que menos se aparta de la que ya
              funciona es la que menos sorpresas trae.

              `correccionDesde` ya trae la fecha del hecho en la zona de la
              planta, que es lo que hace que FEFO evalúe los lotes como se
              evaluaban ese día. Sin eso, una venta de 43 días rebotaría con
              STOCK_INSUFICIENTE: su lote ya venció.
            */}
            <Mostrador
          cuentas={cuentas}
              productos={productos}
              stock={stock}
              correccion={correccionDesde(venta)}
              alCorregir={() => setAbierto(false)}
            />
          </>
        )}
      </Modal>
    </>
  )
}
