// Qué de un error puede ir a los logs del Drive de derechos.

/**
 * Solo el nombre y el código, nunca el mensaje: un `DrizzleQueryError` es `Failed query: … params: …`
 * y arrastra nombres de persona, placas o documentos.
 */
export function errorSinPii(e: unknown): { err: string; code?: string } {
  if (!(e instanceof Error)) return { err: 'desconocido' };
  const code = (e as { code?: unknown }).code ?? (e.cause as { code?: unknown } | undefined)?.code;
  return { err: e.name, ...(typeof code === 'string' ? { code } : {}) };
}
