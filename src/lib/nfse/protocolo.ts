// Fonte única dos valores do protocolo da NFS-e Nacional (confirmar na produção restrita; ver design §10).
import type { Ambiente } from "./tipos";

/**
 * Leiaute da DPS aceito em cada ambiente. "rtc" = leiaute da reforma (XSD 20261124: finNFSe, indDest, cNBS antes de
 * xDescServ); "v101" = leiaute 1.01 de 09/02/2026 (sem esses campos). A homologação já usa "rtc"; a produção usa
 * "v101" até 06/12/2026 e "rtc" a partir de 07/12/2026 (cronograma da Receita).
 */
export type Leiaute = "rtc" | "v101";
export const PRODUCAO_LEIAUTE_RTC_DESDE = "2026-12-07";

/** Leiaute vigente no ambiente na data de emissão (dia no horário de Brasília). */
export function leiautePara(ambiente: Ambiente, data: Date): Leiaute {
  if (ambiente === "homologacao") return "rtc";
  const dia = new Date(data.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  return dia >= PRODUCAO_LEIAUTE_RTC_DESDE ? "rtc" : "v101";
}

export const URLS: Record<Ambiente, { sefin: string; danfse: string }> = {
  homologacao: {
    sefin: "https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional",
    danfse: "https://adn.producaorestrita.nfse.gov.br/danfse",
  },
  producao: {
    sefin: "https://sefin.nfse.gov.br/SefinNacional",
    danfse: "https://adn.nfse.gov.br/danfse",
  },
};

/** Nomes dos campos JSON de envio e retorno. */
export const CAMPOS = {
  envioDps: "dpsXmlGZipB64",
  retornoNfse: "nfseXmlGZipB64",
  envioEvento: "pedidoRegistroEventoXmlGZipB64",
  retornoEvento: "eventoXmlGZipB64",
} as const;

export const TIMEOUT_ENVIO_MS = 30_000;
export const TIMEOUT_CONSULTA_MS = 15_000;

export const ALGORITMO_ASSINATURA = {
  assinatura: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
  digest: "http://www.w3.org/2001/04/xmlenc#sha256",
  canonicalizacao: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
  transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"],
} as const;
