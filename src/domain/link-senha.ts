/**
 * Link dos e-mails de convite e recuperação de senha: `/definir-senha?token_hash=...&type=recovery|invite`.
 * O token só é validado quando a pessoa clica em "Salvar senha" (POST). Abrir o link (GET) não o gasta,
 * então antivírus de e-mail que "testam" links não invalidam mais o convite/recuperação.
 */
export type TokenLink = { tokenHash: string; tipo: "recovery" | "invite" };

export function tokenDoLink(params: URLSearchParams): TokenLink | null {
  const tokenHash = (params.get("token_hash") ?? "").trim();
  const tipo = params.get("type");
  if (!tokenHash || (tipo !== "recovery" && tipo !== "invite")) return null;
  return { tokenHash, tipo };
}

/** Link de senha gerado pelo administrador (tela Usuários), no mesmo formato do link dos e-mails. */
export function montarLinkSenha(urlDefinirSenha: string, tokenHash: string, tipo: TokenLink["tipo"]): string {
  const busca = new URLSearchParams({ token_hash: tokenHash, type: tipo });
  return `${urlDefinirSenha}?${busca.toString()}`;
}
