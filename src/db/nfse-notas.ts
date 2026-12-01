import "server-only";

import type { Json, Tables } from "@/db/database.types";
import type { DadosNota } from "@/domain/nfse-nota";
import { criarClienteSefin, criarTransporteMtls, type ResultadoEmissao } from "@/lib/nfse/cliente-api";
import type { DepsEmissao, NotaRegistro, SituacaoNota } from "@/lib/nfse/servico-emissao";
import type { Ambiente } from "@/lib/nfse/tipos";
import { createServerClient } from "@/lib/supabase/server";

import { obterCertificadoEscritorio } from "./nfse-certificado";

export type NotaFiscal = Tables<"nfse_notas">;

function paraRegistro(n: NotaFiscal): NotaRegistro {
  return {
    id: n.id,
    ambiente: n.ambiente as Ambiente,
    situacao: n.situacao as SituacaoNota,
    dados: n.dados as unknown as DadosNota,
    serie: n.serie,
    n_dps: n.n_dps,
    id_dps: n.id_dps,
    dps_xml: n.dps_xml,
    chave_acesso: n.chave_acesso,
    atualizado_em: n.atualizado_em,
  };
}

/** Dependências reais do serviço de emissão (banco com RLS do usuário logado, certificado e API). */
export async function criarDependenciasReais(): Promise<DepsEmissao> {
  const supabase = await createServerClient();
  const atualizar = async (id: string, linha: Partial<NotaFiscal>) => {
    const { error } = await supabase.from("nfse_notas").update(linha).eq("id", id);
    if (error) throw new Error(`Falha ao gravar a nota: ${error.message}`);
  };

  return {
    repo: {
      async obter(id) {
        const { data, error } = await supabase.from("nfse_notas").select("*").eq("id", id).single();
        if (error || !data) throw new Error("Nota não encontrada.");
        return paraRegistro(data);
      },
      async reservarEnvio(id, versaoLida) {
        // compare-and-set: só reserva se a linha ainda está na versão lida (atualizado_em muda a cada update).
        const { data, error } = await supabase
          .from("nfse_notas")
          .update({ situacao: "enviando" })
          .eq("id", id)
          .eq("atualizado_em", versaoLida)
          .in("situacao", ["rascunho", "rejeitada", "pendente_verificacao", "enviando"])
          .select("id");
        if (error) throw new Error(`Falha ao reservar a nota: ${error.message}`);
        return (data ?? []).length === 1;
      },
      voltarSituacao: (id, situacao) => atualizar(id, { situacao }),
      gravarPreparo: (id, p) => atualizar(id, { ...p, erros: null }),
      async gravarResultado(id, r: ResultadoEmissao) {
        if (r.tipo === "autorizada") {
          await atualizar(id, {
            situacao: "autorizada",
            chave_acesso: r.chaveAcesso,
            nfse_xml: r.nfseXml || null,
            autorizada_em: new Date().toISOString(),
            erros: r.alertas.length ? ({ alertas: r.alertas } as unknown as Json) : null,
          });
        } else if (r.tipo === "rejeitada") {
          await atualizar(id, { situacao: "rejeitada", erros: r.erros as unknown as Json });
        } else {
          await atualizar(id, { situacao: "pendente_verificacao", erros: [{ codigo: "", descricao: r.motivo }] as unknown as Json });
        }
      },
      gravarCancelamento: (id, via, motivo) =>
        atualizar(id, { situacao: "cancelada", cancelamento_via: via, cancelamento_motivo: motivo, cancelada_em: new Date().toISOString() }),
    },
    async proximoNumero(prestadorChave, ambiente, serie) {
      const { data, error } = await supabase.rpc("nfse_proximo_numero", { p_prestador: prestadorChave, p_ambiente: ambiente, p_serie: serie });
      if (error || data == null) throw new Error(`Falha ao numerar a DPS: ${error?.message ?? "sem retorno"}`);
      return Number(data);
    },
    certificado: obterCertificadoEscritorio,
    clienteSefin: (ambiente, cert) => criarClienteSefin(ambiente, criarTransporteMtls(cert)),
    agora: () => new Date(),
  };
}

export type FiltroNotas = { situacao?: string; ambiente?: string };

export async function listarNotas(f: FiltroNotas = {}): Promise<NotaFiscal[]> {
  const supabase = await createServerClient();
  let q = supabase.from("nfse_notas").select("*").order("criado_em", { ascending: false }).limit(200);
  if (f.situacao) q = q.eq("situacao", f.situacao);
  if (f.ambiente) q = q.eq("ambiente", f.ambiente);
  const { data, error } = await q;
  if (error) throw new Error(`Notas: ${error.message}`);
  return data ?? [];
}

export async function obterNota(id: string): Promise<NotaFiscal | null> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("nfse_notas").select("*").eq("id", id).maybeSingle();
  return data;
}
