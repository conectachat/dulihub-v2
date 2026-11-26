import type { Enums } from "@/lib/supabase/database.types";

/**
 * "É da gestão": `owner` ou `admin` — a mesma regra de
 * `private.current_user_manages`, que o banco aplica de novo. Na tela, decide
 * só o que aparece; quem decide de verdade é o banco.
 *
 * Mora aqui, sem import de servidor, para as telas offline (que rodam no
 * navegador) usarem a mesma função de `lib/organizacao.ts`.
 */
export function ehDaGestao(papel: Enums<"member_role"> | null | undefined): boolean {
  return papel === "owner" || papel === "admin";
}
