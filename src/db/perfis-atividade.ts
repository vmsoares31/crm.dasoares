import "server-only";

import type { Tables } from "@/db/database.types";
import { createServerClient } from "@/lib/supabase/server";

export type PerfilAtividade = Tables<"perfis_atividade">;
export type TomadorNfse = Tables<"nfse_tomadores">;

/** Perfis ativos do titular (null = escritório): padrão, favoritos, depois por nome. */
export async function listarPerfis(clienteId: string | null): Promise<PerfilAtividade[]> {
  const supabase = await createServerClient();
  let q = supabase.from("perfis_atividade").select("*").eq("ativo", true);
  q = clienteId ? q.eq("cliente_id", clienteId) : q.is("cliente_id", null);
  const { data, error } = await q
    .order("padrao", { ascending: false })
    .order("favorito", { ascending: false })
    .order("nome");
  if (error) throw new Error(`Perfis de atividade: ${error.message}`);
  return data ?? [];
}

export async function listarTomadores(clienteId: string): Promise<TomadorNfse[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("nfse_tomadores").select("*").eq("cliente_id", clienteId).order("nome");
  if (error) throw new Error(`Tomadores: ${error.message}`);
  return data ?? [];
}
