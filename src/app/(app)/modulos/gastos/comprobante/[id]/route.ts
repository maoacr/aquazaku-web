import { apiServerFetchRaw, getServerUser } from '@/lib/api-server'

/**
 * Ver un comprobante — S4, D5.
 *
 * El enlace «Ver comprobante» del libro apunta acá y no a `api/`: el browser no
 * le habla a `api/` (ADR-0002). Acá se piden los bytes server-to-server, con la
 * cookie de la sesión, y se reenvían tal cual con su tipo y su nombre.
 *
 * `apiServerFetchRaw` y no `apiServerFetch`: el cuerpo son bytes, no JSON, y se
 * pasan como stream sin cargarlos enteros en memoria.
 *
 * Quién puede verlo lo decide `api/` (`gastos:ver` + el alcance del `pos`): su
 * 403 o su 404 pasan con el mismo status (RN-ACC-02).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  /*
   * La ruta valida la sesión por su cuenta: es una URL, se puede pegar en el
   * navegador sin pasar por la pantalla.
   */
  if (!(await getServerUser())) {
    return new Response('Sesión vencida', { status: 401 })
  }

  const { id } = await ctx.params

  /* Solo ids con forma de id: nada de `..` ni `/` armando otra ruta de `api/`. */
  if (!/^[\w-]+$/.test(id)) {
    return new Response('Comprobante no encontrado', { status: 404 })
  }

  const res = await apiServerFetchRaw(`/gastos/movimientos/${id}/comprobante`)

  if (!res.ok) {
    return new Response(await mensajeDe(res), {
      status: res.status,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  const headers = new Headers({
    'Content-Type': res.headers.get('content-type') ?? 'application/octet-stream',
    // Es plata de la empresa: ni un proxy ni el disco del navegador la guardan.
    'Cache-Control': 'private, no-store',
    // El navegador no adivina otro tipo que el que `api/` verificó por firma.
    'X-Content-Type-Options': 'nosniff',
  })
  const disposicion = res.headers.get('content-disposition')
  if (disposicion) headers.set('Content-Disposition', disposicion)
  const largo = res.headers.get('content-length')
  if (largo) headers.set('Content-Length', largo)

  return new Response(res.body, { status: res.status, headers })
}

/** El `mensaje` de `{ code, mensaje }`, o un genérico si `api/` no mandó JSON. */
async function mensajeDe(res: Response): Promise<string> {
  try {
    const cuerpo = (await res.json()) as { mensaje?: string }
    return cuerpo.mensaje ?? 'No pudimos traer el comprobante.'
  } catch {
    return 'No pudimos traer el comprobante.'
  }
}
