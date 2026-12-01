"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Json } from "@/db/database.types";
import { criarDependenciasReais } from "@/db/nfse-notas";
import type { AnexoSimples, FaixaSimples, Regime } from "@/domain/nfse-fiscal";
import type { DadosNota, PrestadorFiscal, TomadorParaNota } from "@/domain/nfse-nota";
import { hojeSP } from "@/domain/datas";
import { conferirEnvioNota, dataCompetenciaSchema, tomadorSchema, valorNotaSchema } from "@/domain/nfse-schemas";
import { registrarAuditoria } from "@/lib/auditoria";
import { SemPermissaoError, exigirPermissao } from "@/lib/auth";
import { cancelarNota, emitirNota, marcarCanceladaNoPortal } from "@/lib/nfse/servico-emissao";
import { createServerClient } from "@/lib/supabase/server";

export type Resultado = { ok?: boolean; erro?: string };

async function autorizar(acao: "nfse.emitir" | "nfse.cancelar"): Promise<string | null> {
  try {
    await exigirPermissao(acao);
    return null;
  } catch (e) {
    return e instanceof SemPermissaoError ? "Você não tem permissão para esta operação." : "Não foi possível verificar suas permissões.";
  }
}

const texto = (d: FormData, k: string) => String(d.get(k) ?? "").trim();
const anexo = (v: string | null) => (v as AnexoSimples | null) ?? null;
const faixa = (v: number | null) => (v as FaixaSimples | null) ?? null;
const regAp = (v: number) => (v === 2 || v === 3 ? v : 1) as 1 | 2 | 3;

/** Monta a cópia da nota (DadosNota) a partir do banco — nunca a partir de dados vindos do navegador. */
async function montarCopia(d: FormData): Promise<{ dados: DadosNota; linha: Record<string, unknown> } | { erro: string }> {
  const supabase = await createServerClient();
  const prestadorId = texto(d, "prestador");
  const perfilId = texto(d, "perfil");
  const data = dataCompetenciaSchema(hojeSP()).safeParse(texto(d, "competencia"));
  if (!data.success) return { erro: data.error.issues[0].message };
  const competencia = data.data;
  const descricao = texto(d, "descricao");
  if (!descricao) return { erro: "Informe a descrição do serviço." };
  const valor = valorNotaSchema.safeParse(texto(d, "valor"));
  if (!valor.success) return { erro: valor.error.issues[0].message };

  let prestador: PrestadorFiscal;
  let clienteId: string | null = null;
  if (prestadorId === "escritorio") {
    const { data: e } = await supabase.from("escritorio").select("*").limit(1).single();
    if (!e) return { erro: "Cadastro do escritório não encontrado." };
    prestador = {
      tipo: "escritorio", clienteId: null, nome: e.razao_social, cnpj: e.cnpj, inscricaoMunicipal: e.inscricao_municipal || null,
      regime: e.regime as Regime | null, codigoMunicipio: e.codigo_municipio_ibge, simplesAnexo: anexo(e.simples_anexo),
      simplesFaixa: faixa(e.simples_faixa), regApTribSN: regAp(e.reg_ap_trib_sn), serie: e.serie_dps,
    };
  } else {
    const { data: c } = await supabase.from("clientes").select("*").eq("id", prestadorId).maybeSingle();
    if (!c || !c.nfse_habilitado) return { erro: "Selecione um prestador habilitado para NFS-e." };
    if (!c.documento || c.documento.length !== 14) return { erro: "O cliente prestador precisa ter CNPJ cadastrado." };
    clienteId = c.id;
    prestador = {
      tipo: "cliente", clienteId: c.id, nome: c.razao_social, cnpj: c.documento, inscricaoMunicipal: c.inscricao_municipal,
      regime: c.regime as Regime | null, codigoMunicipio: c.codigo_municipio_ibge, simplesAnexo: anexo(c.simples_anexo),
      simplesFaixa: faixa(c.simples_faixa), regApTribSN: regAp(c.reg_ap_trib_sn), serie: c.serie_dps,
    };
  }

  const { data: perfil } = await supabase.from("perfis_atividade").select("*").eq("id", perfilId).eq("ativo", true).maybeSingle();
  if (!perfil || perfil.cliente_id !== clienteId) return { erro: "Selecione um perfil de atividade do prestador." };

  let tomador: TomadorParaNota;
  const linha: Record<string, unknown> = { prestador_cliente_id: clienteId, perfil_atividade_id: perfil.id };
  if (prestador.tipo === "escritorio") {
    const { data: t } = await supabase.from("clientes").select("*").eq("id", texto(d, "tomador")).maybeSingle();
    if (!t?.documento) return { erro: "Selecione o cliente tomador (com CPF/CNPJ cadastrado)." };
    const temEndereco = t.codigo_municipio_ibge && t.cep && t.logradouro && t.numero && t.bairro;
    tomador = {
      documento: t.documento, nome: t.razao_social, inscricaoMunicipal: t.inscricao_municipal ?? undefined, email: t.email ?? undefined,
      endereco: temEndereco
        ? { cep: t.cep!, codigoMunicipio: t.codigo_municipio_ibge!, logradouro: t.logradouro!, numero: t.numero!, complemento: t.complemento ?? undefined, bairro: t.bairro! }
        : undefined,
    };
    linha.tomador_cliente_id = t.id;
  } else {
    let tomadorId = texto(d, "tomador");
    if (tomadorId === "novo") {
      const novo = tomadorSchema.safeParse({ documento: texto(d, "novo_documento"), nome: texto(d, "novo_nome"), email: texto(d, "novo_email") });
      if (!novo.success) return { erro: novo.error.issues.map((i) => i.message).join(" · ") };
      // Se o documento já está na agenda, usa o cadastro existente (não apaga endereço/IM já guardados).
      const { data: existente } = await supabase
        .from("nfse_tomadores")
        .select("id")
        .eq("cliente_id", clienteId!)
        .eq("documento", novo.data.documento)
        .maybeSingle();
      if (existente) {
        tomadorId = existente.id;
      } else {
        const { data: t, error } = await supabase
          .from("nfse_tomadores")
          .insert({ ...novo.data, cliente_id: clienteId! })
          .select("id")
          .single();
        if (error || !t) return { erro: "Não foi possível salvar o novo tomador." };
        tomadorId = t.id;
      }
    }
    const { data: t } = await supabase.from("nfse_tomadores").select("*").eq("id", tomadorId).eq("cliente_id", clienteId!).maybeSingle();
    if (!t) return { erro: "Selecione o tomador do serviço." };
    const temEndereco = t.codigo_municipio_ibge && t.cep && t.logradouro && t.numero && t.bairro;
    tomador = {
      documento: t.documento, nome: t.nome, inscricaoMunicipal: t.inscricao_municipal ?? undefined, email: t.email ?? undefined,
      endereco: temEndereco
        ? { cep: t.cep!, codigoMunicipio: t.codigo_municipio_ibge!, logradouro: t.logradouro!, numero: t.numero!, complemento: t.complemento ?? undefined, bairro: t.bairro! }
        : undefined,
    };
    linha.tomador_id = t.id;
  }

  const dados: DadosNota = {
    prestador,
    tomador,
    perfil: {
      nome: perfil.nome, c_trib_nac: perfil.c_trib_nac, c_trib_mun: perfil.c_trib_mun, c_nbs: perfil.c_nbs,
      trib_issqn: perfil.trib_issqn, tp_ret_issqn: perfil.tp_ret_issqn, aliquota_iss: perfil.aliquota_iss,
    },
    descricao,
    valorCentavos: valor.data,
    competencia,
  };
  // A coluna competencia guarda AAAA-MM (filtros/relatórios); a data completa fica na cópia (dados.competencia).
  return { dados, linha: { ...linha, competencia: competencia.slice(0, 7), valor_servico: valor.data } };
}

/** Cria o rascunho e, se pedido, já emite. Redireciona para o detalhe da nota. */
export async function criarNota(_: Resultado, d: FormData): Promise<Resultado> {
  const negado = await autorizar("nfse.emitir");
  if (negado) return { erro: negado };

  const supabase = await createServerClient();
  const { data: e } = await supabase.from("escritorio").select("nfse_ambiente").limit(1).single();
  const ambiente = e?.nfse_ambiente === "producao" ? "producao" : "homologacao";
  const envio = conferirEnvioNota({ id_nota: texto(d, "id_nota"), ambiente_exibido: texto(d, "ambiente_exibido") }, ambiente);
  if ("erro" in envio) return { erro: envio.erro };

  // Reenvio do mesmo formulário (Enter duas vezes, nova tentativa do navegador): vai para a nota já criada.
  const { data: jaExiste } = await supabase.from("nfse_notas").select("id").eq("id", envio.id).maybeSingle();
  if (jaExiste) redirect(`/notas-fiscais/${envio.id}`);

  const copia = await montarCopia(d);
  if ("erro" in copia) return { erro: copia.erro };

  const { error } = await supabase
    .from("nfse_notas")
    .insert({ ...copia.linha, id: envio.id, ambiente, origem: "pedido", dados: copia.dados as unknown as Json } as never);
  if (error) {
    if (error.code === "23505") redirect(`/notas-fiscais/${envio.id}`);
    console.error(`[nfse] criar nota: ${error.message}`);
    return { erro: "Não foi possível criar a nota. Tente novamente." };
  }
  await registrarAuditoria("nfse.nota.criar", "nfse_notas", envio.id, { ambiente });

  let aviso = "";
  if (d.get("acao") === "emitir") {
    try {
      const r = await emitirNota(await criarDependenciasReais(), envio.id);
      await registrarAuditoria("nfse.nota.emitir", "nfse_notas", envio.id, { resultado: r.tipo });
    } catch (err) {
      aviso = err instanceof Error ? err.message : "Não foi possível emitir a nota.";
      console.error(`[nfse] emitir: ${aviso}`);
    }
  }
  revalidatePath("/notas-fiscais");
  redirect(`/notas-fiscais/${envio.id}${aviso ? `?aviso=${encodeURIComponent(aviso)}` : ""}`);
}

export async function emitir(notaId: string): Promise<Resultado> {
  const negado = await autorizar("nfse.emitir");
  if (negado) return { erro: negado };
  try {
    const r = await emitirNota(await criarDependenciasReais(), notaId);
    await registrarAuditoria("nfse.nota.emitir", "nfse_notas", notaId, { resultado: r.tipo });
    revalidatePath(`/notas-fiscais/${notaId}`);
    revalidatePath("/notas-fiscais");
    if (r.tipo === "rejeitada") return { erro: r.erros.map((x) => `${x.codigo} — ${x.descricao}`).join("; ") };
    if (r.tipo === "indeterminada") return { erro: `Sem confirmação da Receita (${r.motivo}). Tente "Verificar e reenviar" em instantes.` };
    if (r.tipo === "ja_enviada") return { erro: "Esta nota já foi enviada." };
    return { ok: true };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não foi possível emitir a nota." };
  }
}

export async function cancelar(notaId: string, _: Resultado, d: FormData): Promise<Resultado> {
  const negado = await autorizar("nfse.cancelar");
  if (negado) return { erro: negado };
  try {
    const r = await cancelarNota(await criarDependenciasReais(), notaId, texto(d, "motivo"));
    if (!r.ok) return { erro: r.erro };
    await registrarAuditoria("nfse.nota.cancelar", "nfse_notas", notaId, { via: "api", motivo: texto(d, "motivo") });
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não foi possível cancelar a nota." };
  }
  revalidatePath(`/notas-fiscais/${notaId}`);
  return { ok: true };
}

export async function marcarCanceladaPortal(notaId: string, _: Resultado, d: FormData): Promise<Resultado> {
  const negado = await autorizar("nfse.emitir");
  if (negado) return { erro: negado };
  const r = await marcarCanceladaNoPortal(await criarDependenciasReais(), notaId, texto(d, "motivo"));
  if (!r.ok) return { erro: r.erro };
  await registrarAuditoria("nfse.nota.cancelar", "nfse_notas", notaId, { via: "portal", motivo: texto(d, "motivo") });
  revalidatePath(`/notas-fiscais/${notaId}`);
  return { ok: true };
}
