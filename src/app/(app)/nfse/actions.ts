"use server";

import { revalidatePath } from "next/cache";

import { parametrosFiscaisSchema, perfilAtividadeSchema, tomadorSchema } from "@/domain/nfse-schemas";
import type { Acao } from "@/domain/permissoes";
import { registrarAuditoria } from "@/lib/auditoria";
import { SemPermissaoError, exigirPermissao } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase/server";

export type Resultado = { ok?: boolean; erro?: string };

async function autorizar(acao: Acao): Promise<string | null> {
  try {
    await exigirPermissao(acao);
    return null;
  } catch (e) {
    return e instanceof SemPermissaoError
      ? "Você não tem permissão para esta operação de nota fiscal."
      : "Não foi possível verificar suas permissões. Tente novamente.";
  }
}

const bruto = (d: FormData) => Object.fromEntries([...d.entries()].filter(([, v]) => typeof v === "string"));
const mensagens = (issues: { message: string }[]) => issues.map((i) => i.message).join(" · ");

function revalidar(clienteId: string | null) {
  revalidatePath(clienteId ? `/clientes/${clienteId}` : "/escritorio/nota-fiscal");
  revalidatePath("/notas-fiscais/nova");
}

/** Cria (perfilId null) ou altera um perfil de atividade do escritório (clienteId null) ou de um cliente. */
export async function salvarPerfil(clienteId: string | null, perfilId: string | null, _: Resultado, dados: FormData): Promise<Resultado> {
  const negado = await autorizar(clienteId ? "nfse.emitir" : "nfse.configurar");
  if (negado) return { erro: negado };
  const r = perfilAtividadeSchema.safeParse(bruto(dados));
  if (!r.success) return { erro: mensagens(r.error.issues) };

  const supabase = await createServerClient();
  if (r.data.padrao) {
    let q = supabase.from("perfis_atividade").update({ padrao: false }).eq("padrao", true);
    q = clienteId ? q.eq("cliente_id", clienteId) : q.is("cliente_id", null);
    if (perfilId) q = q.neq("id", perfilId);
    const { error } = await q;
    if (error) return { erro: "Não foi possível atualizar o perfil padrão. Tente novamente." };
  }
  const linha = { ...r.data, cliente_id: clienteId };
  const { data, error } = perfilId
    ? await supabase.from("perfis_atividade").update(linha).eq("id", perfilId).select("id").single()
    : await supabase.from("perfis_atividade").insert(linha).select("id").single();
  if (error || !data) {
    console.error(`[nfse] salvar perfil: ${error?.message}`);
    return { erro: "Não foi possível salvar o perfil. Tente novamente." };
  }
  await registrarAuditoria("nfse.perfil.salvar", "perfis_atividade", data.id, linha);
  revalidar(clienteId);
  return { ok: true };
}

export async function arquivarPerfil(clienteId: string | null, perfilId: string): Promise<Resultado> {
  const negado = await autorizar(clienteId ? "nfse.emitir" : "nfse.configurar");
  if (negado) return { erro: negado };
  const supabase = await createServerClient();
  const { error } = await supabase.from("perfis_atividade").update({ ativo: false, padrao: false, favorito: false }).eq("id", perfilId);
  if (error) return { erro: "Não foi possível arquivar o perfil. Tente novamente." };
  await registrarAuditoria("nfse.perfil.arquivar", "perfis_atividade", perfilId);
  revalidar(clienteId);
  return { ok: true };
}

export async function salvarTomador(clienteId: string, _: Resultado, dados: FormData): Promise<Resultado> {
  const negado = await autorizar("nfse.emitir");
  if (negado) return { erro: negado };
  const r = tomadorSchema.safeParse(bruto(dados));
  if (!r.success) return { erro: mensagens(r.error.issues) };
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("nfse_tomadores")
    .upsert({ ...r.data, cliente_id: clienteId }, { onConflict: "cliente_id,documento" })
    .select("id")
    .single();
  if (error || !data) {
    console.error(`[nfse] salvar tomador: ${error?.message}`);
    return { erro: "Não foi possível salvar o tomador. Tente novamente." };
  }
  await registrarAuditoria("nfse.tomador.salvar", "nfse_tomadores", data.id, r.data);
  revalidar(clienteId);
  return { ok: true };
}

/** Parâmetros fiscais do cliente e a habilitação para emitir notas em nome dele. */
export async function salvarFiscalCliente(clienteId: string, _: Resultado, dados: FormData): Promise<Resultado> {
  const negado = await autorizar("nfse.emitir");
  if (negado) return { erro: negado };
  const r = parametrosFiscaisSchema.safeParse(bruto(dados));
  if (!r.success) return { erro: mensagens(r.error.issues) };
  const linha = { ...r.data, nfse_habilitado: dados.get("nfse_habilitado") === "on" };
  const supabase = await createServerClient();
  const { error } = await supabase.from("clientes").update(linha).eq("id", clienteId);
  if (error) {
    console.error(`[nfse] fiscal cliente: ${error.message}`);
    return { erro: "Não foi possível salvar. Tente novamente." };
  }
  await registrarAuditoria("nfse.cliente.fiscal", "clientes", clienteId, linha);
  revalidar(clienteId);
  return { ok: true };
}
