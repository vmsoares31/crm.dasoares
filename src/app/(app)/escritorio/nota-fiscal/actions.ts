"use server";

import { revalidatePath } from "next/cache";

import { salvarCertificadoEscritorio } from "@/db/nfse-certificado";
import { confirmacaoAmbienteValida, parametrosFiscaisSchema } from "@/domain/nfse-schemas";
import { registrarAuditoria } from "@/lib/auditoria";
import { SemPermissaoError, exigirPermissao } from "@/lib/auth";
import { CertificadoInvalidoError } from "@/lib/nfse/certificado";
import { createServerClient } from "@/lib/supabase/server";

export type Resultado = { ok?: boolean; erro?: string };

const MAX_CERT = 50 * 1024;

async function autorizar(): Promise<string | null> {
  try {
    await exigirPermissao("nfse.configurar");
    return null;
  } catch (e) {
    return e instanceof SemPermissaoError
      ? "Você não tem permissão para configurar a nota fiscal."
      : "Não foi possível verificar suas permissões. Tente novamente.";
  }
}

async function idEscritorio(): Promise<string | null> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("escritorio").select("id").limit(1).single();
  return data?.id ?? null;
}

export async function salvarParametrosFiscais(_: Resultado, dados: FormData): Promise<Resultado> {
  const negado = await autorizar();
  if (negado) return { erro: negado };
  const bruto = Object.fromEntries([...dados.entries()].filter(([, v]) => typeof v === "string"));
  const r = parametrosFiscaisSchema.safeParse(bruto);
  if (!r.success) return { erro: r.error.issues.map((i) => i.message).join(" · ") };

  const id = await idEscritorio();
  if (!id) return { erro: "Cadastro do escritório não encontrado." };
  const supabase = await createServerClient();
  const { error } = await supabase.from("escritorio").update(r.data).eq("id", id);
  if (error) {
    console.error(`[nfse] salvar parâmetros: ${error.message}`);
    return { erro: "Não foi possível salvar. Tente novamente." };
  }
  await registrarAuditoria("nfse.parametros", "escritorio", id, r.data);
  revalidatePath("/escritorio/nota-fiscal");
  return { ok: true };
}

export async function enviarCertificado(_: Resultado, dados: FormData): Promise<Resultado> {
  const negado = await autorizar();
  if (negado) return { erro: negado };
  const arquivo = dados.get("certificado");
  const senha = String(dados.get("senha") ?? "");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Selecione o arquivo do certificado (.pfx ou .p12)." };
  if (!/\.(pfx|p12)$/i.test(arquivo.name)) return { erro: "O certificado deve ser um arquivo .pfx ou .p12." };
  if (arquivo.size > MAX_CERT) return { erro: "Arquivo grande demais para um certificado A1." };
  if (!senha) return { erro: "Informe a senha do certificado." };

  try {
    const r = await salvarCertificadoEscritorio(Buffer.from(await arquivo.arrayBuffer()), senha);
    const id = await idEscritorio();
    await registrarAuditoria("nfse.certificado", "escritorio", id, { titular: r.titular, validoAte: r.validoAte.toISOString() });
  } catch (e) {
    if (e instanceof CertificadoInvalidoError) return { erro: e.message };
    console.error(`[nfse] certificado: ${e instanceof Error ? e.message : e}`);
    return { erro: e instanceof Error && e.message.includes("NFSE_CHAVE_CRIPTO") ? e.message : "Não foi possível guardar o certificado. Tente novamente." };
  }
  revalidatePath("/escritorio/nota-fiscal");
  return { ok: true };
}

export async function alterarAmbiente(_: Resultado, dados: FormData): Promise<Resultado> {
  const negado = await autorizar();
  if (negado) return { erro: negado };
  const destino = dados.get("ambiente") === "producao" ? "producao" : "homologacao";
  if (!confirmacaoAmbienteValida(destino, String(dados.get("confirmacao") ?? ""))) {
    return { erro: "Para emitir notas com valor fiscal, digite PRODUÇÃO no campo de confirmação." };
  }
  const id = await idEscritorio();
  if (!id) return { erro: "Cadastro do escritório não encontrado." };
  const supabase = await createServerClient();
  const { error } = await supabase.from("escritorio").update({ nfse_ambiente: destino }).eq("id", id);
  if (error) return { erro: "Não foi possível alterar o ambiente. Tente novamente." };
  await registrarAuditoria("nfse.ambiente", "escritorio", id, { ambiente: destino });
  revalidatePath("/escritorio/nota-fiscal");
  revalidatePath("/notas-fiscais");
  return { ok: true };
}
