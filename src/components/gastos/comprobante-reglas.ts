/**
 * Qué archivo se acepta como comprobante — S4, D5 (A4).
 *
 * Sin `'use client'`: lo leen el campo del navegador —para avisar antes de
 * subir 5 MB al servidor— y el Server Action —para no registrar el gasto si el
 * archivo igual va a ser rechazado—. Quien decide de verdad es `api/`, que
 * además verifica la firma de los bytes y no solo el tipo declarado.
 */

export const TIPOS_DE_COMPROBANTE = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

/** 5 MB, en bytes. */
export const MAXIMO_DE_COMPROBANTE = 5 * 1024 * 1024

export const MENSAJE_DE_TAMANO = 'El comprobante pesa más de 5 MB. Suba un archivo más liviano.'
export const MENSAJE_DE_TIPO = 'El comprobante tiene que ser PDF, JPG, PNG o WebP.'

/** Lo que el navegador manda cuando no se eligió archivo: vacío y sin nombre. */
export function esArchivoElegido(valor: FormDataEntryValue | null): valor is File {
  return typeof valor === 'object' && valor !== null && valor.size > 0
}

/** El problema del archivo, o `null` si se puede subir. */
export function problemaDelComprobante(archivo: { size: number; type: string }): string | null {
  if (archivo.size > MAXIMO_DE_COMPROBANTE) return MENSAJE_DE_TAMANO
  if (!(TIPOS_DE_COMPROBANTE as readonly string[]).includes(archivo.type)) return MENSAJE_DE_TIPO

  return null
}
