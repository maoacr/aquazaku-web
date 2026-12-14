/**
 * Días de la planta relativos a hoy, para los tests que dependen del calendario.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────
 *
 * El modal de corrección calcula su `min` desde el reloj REAL: en
 * `mostrador.tsx`, `HACE_90_DIAS` sale de `Intl` sobre `Date.now()` al cargar el
 * módulo. Una venta de fixture con `createdAt` escrito a mano —`2026-09-15`—
 * empieza dentro de esa ventana y se cae sola cuando el calendario avanza.
 *
 * Pasó: el 14-dic-2026 ese `2026-09-15` quedó EXACTAMENTE en el borde de los
 * noventa días, y los tests que editan la fecha a un día anterior ya daban
 * rojo. Nadie tocó el componente.
 *
 * `api/` tiene el mismo helper por la misma razón, en `src/test/dia.ts`.
 *
 * ── Por qué el mediodía ─────────────────────────────────────────────────────
 *
 * Restar días sobre el mediodía de la planta y no sobre medianoche deja doce
 * horas de margen a cada lado: ni el horario de verano ajeno ni el offset de la
 * máquina pueden correr el resultado al día vecino.
 */
const ZONA_DE_LA_PLANTA = 'America/Bogota'

function diaDeHoyEnLaPlanta(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_DE_LA_PLANTA }).format(new Date())
}

/** El día de la planta de hace `dias` días, como `AAAA-MM-DD`. `haceDias(0)` es hoy. */
export function haceDias(dias: number): string {
  const mediodia = new Date(`${diaDeHoyEnLaPlanta()}T12:00:00-05:00`)
  mediodia.setDate(mediodia.getDate() - dias)

  return mediodia.toISOString().slice(0, 10)
}

/** El mismo día, como instante ISO: el mediodía de la planta en UTC. */
export function instanteHaceDias(dias: number): string {
  return `${haceDias(dias)}T17:00:00.000Z`
}
