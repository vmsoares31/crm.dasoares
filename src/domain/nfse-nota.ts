// Monta os dados da DPS a partir da cópia gravada na nota (domínio puro).
import type { Ambiente, DadosDps, EnderecoNacional } from "@/lib/nfse/tipos";

import { formatarDocumento } from "./documentos";
import {
  aliquotaNominalSimples,
  bloqueioEmissao,
  opSimpNacDoRegime,
  type AnexoSimples,
  type FaixaSimples,
  type Regime,
} from "./nfse-fiscal";

export type PrestadorFiscal = {
  tipo: "escritorio" | "cliente";
  clienteId: string | null;
  nome?: string;
  cnpj: string;
  inscricaoMunicipal: string | null;
  regime: Regime | null;
  codigoMunicipio: string | null;
  simplesAnexo: AnexoSimples | null;
  simplesFaixa: FaixaSimples | null;
  regApTribSN: 1 | 2 | 3;
  serie: string;
};

export type PerfilParaNota = {
  nome?: string;
  c_trib_nac: string;
  c_trib_mun: string | null;
  c_nbs: string | null;
  trib_issqn: number;
  tp_ret_issqn: number;
  aliquota_iss: number | null;
};

export type TomadorParaNota = {
  documento: string;
  nome: string;
  inscricaoMunicipal?: string;
  email?: string;
  endereco?: EnderecoNacional;
};

/** Cópia completa gravada em nfse_notas.dados: a nota não muda se o cadastro mudar. */
export type DadosNota = {
  prestador: PrestadorFiscal;
  tomador: TomadorParaNota;
  perfil: PerfilParaNota;
  descricao: string;
  valorCentavos: number;
  competencia: string;
};

export function montarDadosDps(nota: DadosNota, p: { ambiente: Ambiente; numero: number; emitidaEm: Date }): DadosDps {
  const pr = nota.prestador;
  const bloqueio = bloqueioEmissao({ regime: pr.regime, codigoMunicipio: pr.codigoMunicipio });
  if (bloqueio) throw new Error(bloqueio);
  const regime = pr.regime as Regime;
  const municipio = pr.codigoMunicipio as string;
  const opSimpNac = opSimpNacDoRegime(regime);

  let percentualTributosSN: number | undefined;
  if (opSimpNac === 3) {
    if (!pr.simplesAnexo || !pr.simplesFaixa) {
      throw new Error("Cadastre o Anexo e a faixa do Simples do prestador antes de emitir.");
    }
    percentualTributosSN = aliquotaNominalSimples(pr.simplesAnexo, pr.simplesFaixa);
  }

  return {
    ambiente: p.ambiente,
    serie: pr.serie,
    numero: p.numero,
    emitidaEm: p.emitidaEm,
    competencia: nota.competencia,
    codigoMunicipioEmissor: municipio,
    prestador: {
      cnpj: pr.cnpj,
      inscricaoMunicipal: pr.inscricaoMunicipal || undefined,
      opSimpNac,
      regApTribSN: opSimpNac === 3 ? pr.regApTribSN : undefined,
      regEspTrib: 0,
    },
    tomador: nota.tomador,
    servico: {
      codigoMunicipioPrestacao: municipio,
      cTribNac: nota.perfil.c_trib_nac,
      cTribMun: nota.perfil.c_trib_mun ?? undefined,
      cNBS: nota.perfil.c_nbs ?? undefined,
      descricao: nota.descricao,
    },
    valores: {
      servicoCentavos: nota.valorCentavos,
      tribIssqn: nota.perfil.trib_issqn as 1 | 2 | 3 | 4,
      tpRetIssqn: nota.perfil.tp_ret_issqn as 1 | 2 | 3,
      aliquotaIss: nota.perfil.aliquota_iss ?? undefined,
      percentualTributosSN,
    },
  };
}

export function resumoNota(dados: DadosNota): { codigos: string; prestador: string; tomador: string } {
  const pf = dados.perfil;
  return {
    codigos: [`Trib. nacional ${pf.c_trib_nac}`, pf.c_trib_mun && `compl. ${pf.c_trib_mun}`, pf.c_nbs && `NBS ${pf.c_nbs}`]
      .filter(Boolean)
      .join(" · "),
    prestador: `${dados.prestador.nome ?? (dados.prestador.tipo === "escritorio" ? "Escritório" : "Cliente")} (${formatarDocumento(dados.prestador.cnpj)})`,
    tomador: `${dados.tomador.nome} (${formatarDocumento(dados.tomador.documento)})`,
  };
}
