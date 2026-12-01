// Montagem do XML da DPS (leiaute 1.01). Módulo puro: não assina nem envia.
import { LEIAUTE_POR_AMBIENTE } from "./protocolo";
import { codigoAmbiente, type DadosDps, type EnderecoNacional } from "./tipos";
import { DECLARACAO_XML, dataHoraBrasilia, decimal2, el } from "./xml";

export const NAMESPACE_NFSE = "http://www.sped.fazenda.gov.br/nfse";
export const VERSAO_LEIAUTE = "1.01";
export const VERSAO_APLICATIVO = "CRM-DASOARES-1.0";

const so = (s: string) => s.replace(/\D/g, "");

export function montarIdDps(
  d: Pick<DadosDps, "codigoMunicipioEmissor" | "prestador" | "serie" | "numero">,
): string {
  const cnpj = so(d.prestador.cnpj);
  if (cnpj.length !== 14) throw new Error("CNPJ do prestador deve ter 14 dígitos.");
  if (!/^[0-9]{7}$/.test(d.codigoMunicipioEmissor)) throw new Error("Código IBGE do município deve ter 7 dígitos.");
  if (!Number.isInteger(d.numero) || d.numero < 1) throw new Error("Número da DPS deve ser inteiro positivo.");
  return `DPS${d.codigoMunicipioEmissor}2${cnpj}${so(d.serie).padStart(5, "0")}${String(d.numero).padStart(15, "0")}`;
}

function documento(doc: string): string {
  const d = so(doc);
  if (d.length === 14) return el("CNPJ", d);
  if (d.length === 11) return el("CPF", d);
  throw new Error("Documento do tomador inválido: precisa ter 11 (CPF) ou 14 (CNPJ) dígitos.");
}

function endereco(e: EnderecoNacional | undefined): string {
  if (!e) return "";
  return (
    "<end>" +
    `<endNac>${el("cMun", e.codigoMunicipio)}${el("CEP", so(e.cep))}</endNac>` +
    el("xLgr", e.logradouro) +
    el("nro", e.numero) +
    el("xCpl", e.complemento) +
    el("xBairro", e.bairro) +
    "</end>"
  );
}

/** ME/EPP informa o % aproximado de tributos do Simples; os demais, indTotTrib = 0. */
function totTrib(opSimpNac: 1 | 2 | 3, percentualSN: number | undefined): string {
  if (opSimpNac !== 3) return el("indTotTrib", 0);
  if (percentualSN === undefined || !(percentualSN >= 0 && percentualSN < 100)) {
    throw new Error("Informe o percentual aproximado de tributos do Simples Nacional (entre 0 e 99,99).");
  }
  return el("pTotTribSN", percentualSN.toFixed(2));
}

/** 'AAAA-MM' → dia 1 do mês; 'AAAA-MM-DD' → a própria data (precisa existir no calendário). */
export function dataCompetencia(c: string): string {
  const data = /^\d{4}-(0[1-9]|1[0-2])$/.test(c) ? `${c}-01` : c;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  const valida = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === data;
  if (!valida) throw new Error("Data de competência inválida (use AAAA-MM-DD).");
  return data;
}

export function montarDps(d: DadosDps): { id: string; xml: string } {
  const id = montarIdDps(d);
  const dCompet = dataCompetencia(d.competencia);
  const p = d.prestador;
  const t = d.tomador;
  const s = d.servico;
  const v = d.valores;

  const prest =
    "<prest>" +
    el("CNPJ", so(p.cnpj)) +
    el("IM", p.inscricaoMunicipal) +
    el("xNome", p.nome) +
    el("fone", p.fone) +
    el("email", p.email) +
    "<regTrib>" +
    el("opSimpNac", p.opSimpNac) +
    (p.opSimpNac === 3 ? el("regApTribSN", p.regApTribSN) : "") +
    el("regEspTrib", p.regEspTrib) +
    "</regTrib>" +
    "</prest>";

  const toma =
    "<toma>" +
    documento(t.documento) +
    el("IM", t.inscricaoMunicipal) +
    el("xNome", t.nome) +
    endereco(t.endereco) +
    el("email", t.email) +
    "</toma>";

  const rtc = LEIAUTE_POR_AMBIENTE[d.ambiente] === "rtc";
  const serv =
    "<serv>" +
    `<locPrest>${el("cLocPrestacao", s.codigoMunicipioPrestacao)}</locPrest>` +
    "<cServ>" +
    el("cTribNac", s.cTribNac) +
    el("cTribMun", s.cTribMun) +
    // a ordem de cNBS e xDescServ difere entre os leiautes
    (rtc ? el("cNBS", s.cNBS) + el("xDescServ", s.descricao) : el("xDescServ", s.descricao) + el("cNBS", s.cNBS)) +
    "</cServ>" +
    "</serv>";

  const valores =
    "<valores>" +
    `<vServPrest>${el("vServ", decimal2(v.servicoCentavos))}</vServPrest>` +
    "<trib>" +
    "<tribMun>" +
    el("tribISSQN", v.tribIssqn) +
    el("tpRetISSQN", v.tpRetIssqn) +
    (v.aliquotaIss !== undefined ? el("pAliq", v.aliquotaIss.toFixed(2)) : "") +
    "</tribMun>" +
    `<totTrib>${totTrib(p.opSimpNac, v.percentualTributosSN)}</totTrib>` +
    "</trib>" +
    "</valores>";

  const ibscbs = d.ibscbs
    ? "<IBSCBS>" +
      el("indFinal", d.ibscbs.indFinal) +
      el("cIndOp", d.ibscbs.cIndOp) +
      "<valores><trib>" +
      el("CST", d.ibscbs.cst) +
      el("cClassTrib", d.ibscbs.cClassTrib) +
      "</trib></valores>" +
      "</IBSCBS>"
    : "";

  const infDPS =
    `<infDPS Id="${id}">` +
    el("tpAmb", codigoAmbiente(d.ambiente)) +
    el("dhEmi", dataHoraBrasilia(new Date(d.emitidaEm.getTime() - 60_000))) +
    el("verAplic", VERSAO_APLICATIVO) +
    el("serie", so(d.serie)) +
    el("nDPS", d.numero) +
    el("dCompet", dCompet) +
    el("tpEmit", 1) +
    (rtc ? el("finNFSe", 0) : "") +
    el("cLocEmi", d.codigoMunicipioEmissor) +
    prest +
    toma +
    (rtc ? el("indDest", 0) : "") +
    serv +
    valores +
    ibscbs +
    "</infDPS>";

  return { id, xml: `${DECLARACAO_XML}<DPS xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_LEIAUTE}">${infDPS}</DPS>` };
}
