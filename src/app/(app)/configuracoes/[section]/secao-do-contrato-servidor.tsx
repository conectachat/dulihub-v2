import { contextoAtual, ehDaGestao, SEM_ORGANIZACAO } from "@/lib/organizacao";

import { SecaoDoContrato } from "./secao-do-contrato";

/** A casca de servidor: descobre a organização e se a pessoa é da gestão. */
export async function SecaoDoContratoServidor() {
  const { organizationId, papel } = await contextoAtual();
  if (!organizationId) return <p className="text-sm text-muted-foreground">{SEM_ORGANIZACAO}</p>;
  return <SecaoDoContrato organizationId={organizationId} daGestao={ehDaGestao(papel)} />;
}
