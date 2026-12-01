// Pedido de registro de evento de cancelamento (e101101). Módulo puro: não assina nem envia.
import { NAMESPACE_NFSE, VERSAO_APLICATIVO, VERSAO_LEIAUTE } from "./montar-dps";
import { codigoAmbiente, type Ambiente } from "./tipos";
import { DECLARACAO_XML, dataHoraBrasilia, el } from "./xml";

export const EVENTO_CANCELAMENTO = "101101";

export function montarPedidoCancelamento(p: {
  ambiente: Ambiente;
  chaveAcesso: string;
  /** CNPJ do certificado que assina (o escritório, também nas notas de clientes). */
  cnpjAutor: string;
  emitidoEm: Date;
  /** 1 erro na emissão, 2 serviço não prestado, 9 outros. */
  codigoMotivo: 1 | 2 | 9;
  motivo: string;
}): { id: string; xml: string } {
  if (!/^[0-9A-Z]{50}$/.test(p.chaveAcesso)) throw new Error("A chave de acesso da NFS-e deve ter 50 caracteres.");
  const motivo = p.motivo.trim();
  if (motivo.length < 15 || motivo.length > 255) throw new Error("O motivo do cancelamento deve ter de 15 a 255 caracteres.");
  const cnpj = p.cnpjAutor.replace(/\D/g, "");
  if (cnpj.length !== 14) throw new Error("CNPJ do autor deve ter 14 dígitos.");

  const id = `PRE${p.chaveAcesso}${EVENTO_CANCELAMENTO}`;
  const inf =
    `<infPedReg Id="${id}">` +
    el("tpAmb", codigoAmbiente(p.ambiente)) +
    el("verAplic", VERSAO_APLICATIVO) +
    el("dhEvento", dataHoraBrasilia(new Date(p.emitidoEm.getTime() - 60_000))) +
    el("CNPJAutor", cnpj) +
    el("chNFSe", p.chaveAcesso) +
    `<e${EVENTO_CANCELAMENTO}>` +
    el("xDesc", "Cancelamento de NFS-e") +
    el("cMotivo", p.codigoMotivo) +
    el("xMotivo", motivo) +
    `</e${EVENTO_CANCELAMENTO}>` +
    "</infPedReg>";
  return { id, xml: `${DECLARACAO_XML}<pedRegEvento xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_LEIAUTE}">${inf}</pedRegEvento>` };
}
