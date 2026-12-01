// Fonte única dos valores do protocolo da NFS-e Nacional (confirmar na produção restrita; ver design §10).
import type { Ambiente } from "./tipos";

/**
 * Leiaute da DPS aceito em cada ambiente. Em 12/2026 a homologação já usa o leiaute da reforma ("rtc": com
 * finNFSe/indDest e cNBS antes de xDescServ); a produção ainda usa o 1.01 anterior ("v101"). Quando a Receita
 * levar o leiaute novo para a produção, trocar aqui e atualizar src/lib/nfse/xsd/producao.
 */
export type Leiaute = "rtc" | "v101";
export const LEIAUTE_POR_AMBIENTE: Record<Ambiente, Leiaute> = { homologacao: "rtc", producao: "v101" };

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
