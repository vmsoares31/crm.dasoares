// Orquestra emissão e cancelamento de uma nota gravada. Dependências injetadas (banco, certificado, API).
import { montarDadosDps, type DadosNota } from "@/domain/nfse-nota";

import { assinarXml } from "./assinar";
import type { CertificadoA1 } from "./certificado";
import { emitirComSeguranca, type ClienteSefin, type ResultadoEmissao } from "./cliente-api";
import { decimal2 } from "./xml";
import { montarDps } from "./montar-dps";
import { montarPedidoCancelamento } from "./montar-evento";
import type { Ambiente } from "./tipos";
import { validarXsd } from "./validar-xsd";

export type SituacaoNota = "rascunho" | "enviando" | "autorizada" | "rejeitada" | "pendente_verificacao" | "cancelada";

export type NotaRegistro = {
  id: string;
  ambiente: Ambiente;
  situacao: SituacaoNota;
  dados: DadosNota;
  serie: string | null;
  n_dps: number | null;
  id_dps: string | null;
  dps_xml: string | null;
  chave_acesso: string | null;
  /** Versão da linha (atualizado_em): a reserva só vale se ninguém mexeu na nota depois da leitura. */
  atualizado_em: string;
};

export type DepsEmissao = {
  repo: {
    obter(id: string): Promise<NotaRegistro>;
    /** → enviando, só se a linha ainda estiver na versão lida (compare-and-set atômico). */
    reservarEnvio(id: string, versaoLida: string): Promise<boolean>;
    voltarSituacao(id: string, situacao: SituacaoNota): Promise<void>;
    gravarPreparo(id: string, p: { serie: string; n_dps: number; id_dps: string; dps_xml: string }): Promise<void>;
    gravarResultado(id: string, r: ResultadoEmissao): Promise<void>;
    gravarCancelamento(id: string, via: "api" | "portal", motivo: string): Promise<void>;
  };
  proximoNumero(prestadorChave: string, ambiente: Ambiente, serie: string): Promise<number>;
  certificado(): Promise<CertificadoA1>;
  clienteSefin(ambiente: Ambiente, cert: CertificadoA1): ClienteSefin;
  agora(): Date;
};

export const MSG_CANCELAR_NO_PORTAL = "Notas de clientes são canceladas no portal. Use 'Marcar como cancelada no portal'.";

/** Nota em "enviando" há mais que isto é considerada travada (ex.: servidor reiniciado durante o envio). */
export const ENVIANDO_TRAVADA_MS = 3 * 60_000;

function podeReservar(n: NotaRegistro, agora: Date): boolean {
  if (n.situacao === "rascunho" || n.situacao === "rejeitada" || n.situacao === "pendente_verificacao") return true;
  if (n.situacao !== "enviando" || !n.dps_xml || !n.id_dps) return false;
  const t = Date.parse(n.atualizado_em);
  return Number.isFinite(t) && agora.getTime() - t > ENVIANDO_TRAVADA_MS;
}

/** A NFS-e devolvida pela Receita é desta nota? (protege a recuperação por Id de DPS de séries usadas fora do CRM) */
export function nfseConfere(nfseXml: string, dados: DadosNota): boolean {
  if (!nfseXml) return true;
  return nfseXml.includes(dados.prestador.cnpj) && nfseXml.includes(`<vServ>${decimal2(dados.valorCentavos)}</vServ>`);
}

export async function emitirNota(deps: DepsEmissao, notaId: string): Promise<ResultadoEmissao | { tipo: "ja_enviada" }> {
  const nota = await deps.repo.obter(notaId);
  if (!podeReservar(nota, deps.agora())) return { tipo: "ja_enviada" };
  if (!(await deps.repo.reservarEnvio(notaId, nota.atualizado_em))) return { tipo: "ja_enviada" };

  let cert: CertificadoA1;
  let idDps: string;
  let xml: string;
  try {
    cert = await deps.certificado();
    if ((nota.situacao === "pendente_verificacao" || nota.situacao === "enviando") && nota.dps_xml && nota.id_dps) {
      // Pode já ter sido autorizada: reenviar o MESMO XML (emitirComSeguranca consulta antes de repetir).
      idDps = nota.id_dps;
      xml = nota.dps_xml;
    } else {
      const serie = nota.dados.prestador.serie;
      // Valida os cadastros antes de consumir um número.
      montarDadosDps(nota.dados, { ambiente: nota.ambiente, numero: 1, emitidaEm: deps.agora() });
      const numero =
        nota.n_dps ?? (await deps.proximoNumero(nota.dados.prestador.clienteId ?? "escritorio", nota.ambiente, serie));
      const emitidaEm = deps.agora();
      const dps = montarDps(montarDadosDps(nota.dados, { ambiente: nota.ambiente, numero, emitidaEm }));
      const xsd = await validarXsd(dps.xml, "DPS", nota.ambiente, emitidaEm);
      if (!xsd.valido) {
        const r: ResultadoEmissao = { tipo: "rejeitada", erros: xsd.erros.map((e) => ({ codigo: "XSD", descricao: e })) };
        await deps.repo.gravarPreparo(notaId, { serie, n_dps: numero, id_dps: dps.id, dps_xml: dps.xml });
        await deps.repo.gravarResultado(notaId, r);
        return r;
      }
      idDps = dps.id;
      xml = assinarXml(dps.xml, "infDPS", cert);
      await deps.repo.gravarPreparo(notaId, { serie, n_dps: numero, id_dps: idDps, dps_xml: xml });
    }
  } catch (e) {
    await deps.repo.voltarSituacao(notaId, nota.situacao === "enviando" ? "pendente_verificacao" : nota.situacao);
    throw e;
  }

  let r = await emitirComSeguranca(deps.clienteSefin(nota.ambiente, cert), idDps, xml);
  if (r.tipo === "autorizada" && !nfseConfere(r.nfseXml, nota.dados)) {
    r = {
      tipo: "indeterminada",
      motivo: `A Receita devolveu a NFS-e ${r.chaveAcesso}, mas ela não confere com esta nota (prestador/valor). Verifique no portal antes de qualquer reenvio.`,
    };
  }
  await deps.repo.gravarResultado(notaId, r);
  return r;
}

export async function cancelarNota(
  deps: DepsEmissao,
  notaId: string,
  motivo: string,
  codigoMotivo: 1 | 2 | 9 = 1,
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const nota = await deps.repo.obter(notaId);
  if (nota.dados.prestador.tipo === "cliente") return { ok: false, erro: MSG_CANCELAR_NO_PORTAL };
  if (nota.situacao !== "autorizada" || !nota.chave_acesso) return { ok: false, erro: "Só notas autorizadas podem ser canceladas." };

  const cert = await deps.certificado();
  if (!cert.cnpj) return { ok: false, erro: "O certificado não traz o CNPJ do escritório." };
  let pedido: { xml: string };
  try {
    pedido = montarPedidoCancelamento({
      ambiente: nota.ambiente,
      chaveAcesso: nota.chave_acesso,
      cnpjAutor: cert.cnpj,
      emitidoEm: deps.agora(),
      codigoMotivo,
      motivo,
    });
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : String(e) };
  }
  const xsd = await validarXsd(pedido.xml, "pedRegEvento", nota.ambiente, deps.agora());
  if (!xsd.valido) return { ok: false, erro: `Pedido de cancelamento inválido: ${xsd.erros.join("; ")}` };

  const r = await deps.clienteSefin(nota.ambiente, cert).registrarEvento(nota.chave_acesso, assinarXml(pedido.xml, "infPedReg", cert));
  if (r.tipo === "registrado") {
    await deps.repo.gravarCancelamento(notaId, "api", motivo.trim());
    return { ok: true };
  }
  if (r.tipo === "rejeitado") return { ok: false, erro: r.erros.map((e) => `${e.codigo} — ${e.descricao}`).join("; ") };
  return { ok: false, erro: `Não foi possível confirmar o cancelamento (${r.motivo}). Verifique a nota no portal antes de tentar de novo.` };
}

export async function marcarCanceladaNoPortal(
  deps: DepsEmissao,
  notaId: string,
  motivo: string,
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const nota = await deps.repo.obter(notaId);
  if (nota.dados.prestador.tipo !== "cliente") return { ok: false, erro: "Notas do escritório são canceladas pelo CRM." };
  if (nota.situacao !== "autorizada") return { ok: false, erro: "Só notas autorizadas podem ser marcadas como canceladas." };
  if (!motivo.trim()) return { ok: false, erro: "Informe o motivo do cancelamento." };
  await deps.repo.gravarCancelamento(notaId, "portal", motivo.trim());
  return { ok: true };
}
