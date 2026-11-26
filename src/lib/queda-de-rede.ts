type Falha = { code?: string | null; message?: string | null; status?: number | null } | null | undefined;

/**
 * Queda de rede que chegou como **resposta**, não como exceção.
 *
 * É o que o supabase-js faz em POST, PATCH e DELETE: `status` 0, `code`
 * vazio, mensagem do `fetch`. A fila e as telas que só funcionam com internet
 * usam a mesma regra.
 */
export function caiuARede(falha: Falha): boolean {
  if (!falha) return false;
  if (falha.status === 0) return true;
  return !falha.code && /fetch|network|load failed/i.test(falha.message ?? "");
}
