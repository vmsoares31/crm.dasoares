// Cliente da API SEFIN Nacional / ADN (DANFSe). O transporte é injetado: mTLS em produção, falso nos testes.
import { gunzipSync, gzipSync } from "node:zlib";

import { Agent, fetch } from "undici";

import { opcoesTls, type CertificadoA1 } from "./certificado";
import { CAMPOS, TIMEOUT_CONSULTA_MS, TIMEOUT_ENVIO_MS, URLS } from "./protocolo";
import { codigoAmbiente, type Ambiente } from "./tipos";

export type Transporte = (req: {
  metodo: "GET" | "POST" | "HEAD";
  url: string;
  corpo?: unknown;
  timeoutMs: number;
}) => Promise<{ status: number; corpo: unknown; bytes?: Buffer }>;

export type ErroApi = { codigo: string; descricao: string };

export type ResultadoEmissao =
  | { tipo: "autorizada"; chaveAcesso: string; nfseXml: string; alertas: unknown[] }
  | { tipo: "rejeitada"; erros: ErroApi[] }
  | { tipo: "indeterminada"; motivo: string };

export function codificarXml(xml: string): string {
  return gzipSync(Buffer.from(xml, "utf8")).toString("base64");
}

export function decodificarXml(b64: string): string {
  return gunzipSync(Buffer.from(b64, "base64")).toString("utf8");
}

/** Transporte HTTPS com o certificado A1 do escritório (TLS mútuo). */
export function criarTransporteMtls(cert: CertificadoA1): Transporte {
  // A SEFIN recusa HTTP/2 (NGHTTP2_HTTP_1_1_REQUIRED): forçar HTTP/1.1.
  const agente = new Agent({ allowH2: false, connect: opcoesTls(cert) });
  return async ({ metodo, url, corpo, timeoutMs }) => {
    const resp = await fetch(url, {
      method: metodo,
      dispatcher: agente,
      signal: AbortSignal.timeout(timeoutMs),
      headers: corpo === undefined ? { Accept: "application/json" } : { "Content-Type": "application/json", Accept: "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const bytes = metodo === "HEAD" ? Buffer.alloc(0) : Buffer.from(await resp.arrayBuffer());
    const tipo = resp.headers.get("content-type") ?? "";
    let json: unknown = null;
    if (tipo.includes("json") && bytes.length) {
      try {
        json = JSON.parse(bytes.toString("utf8"));
      } catch {
        json = bytes.toString("utf8");
      }
    } else if (!tipo.includes("pdf") && bytes.length) {
      json = bytes.toString("utf8");
    }
    return { status: resp.status, corpo: json, bytes };
  };
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

function errosDe(corpo: unknown): ErroApi[] {
  const o = obj(corpo);
  const unico = o.erro ?? o.Erro;
  // A SEFIN usa "erros" (lista) na emissão e "erro" (objeto ou lista) nas consultas e eventos.
  const lista = (o.erros ?? o.Erros ?? (unico ? (Array.isArray(unico) ? unico : [unico]) : undefined)) as unknown;
  if (!Array.isArray(lista)) return [{ codigo: "", descricao: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }];
  return lista.map((e) => {
    const x = obj(e);
    return { codigo: String(x.codigo ?? x.Codigo ?? ""), descricao: String(x.descricao ?? x.Descricao ?? x.mensagem ?? "") };
  });
}

function mensagem(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function criarClienteSefin(ambiente: Ambiente, transporte: Transporte) {
  const base = URLS[ambiente].sefin;

  function conferirAmbiente(xml: string) {
    const tp = /<tpAmb>(\d)<\/tpAmb>/.exec(xml)?.[1];
    if (tp !== String(codigoAmbiente(ambiente))) {
      throw new Error(`O XML é de outro ambiente (tpAmb=${tp ?? "ausente"}); este cliente envia para ${ambiente}.`);
    }
  }

  return {
    async emitir(xmlAssinado: string): Promise<ResultadoEmissao> {
      conferirAmbiente(xmlAssinado);
      let r: Awaited<ReturnType<Transporte>>;
      try {
        r = await transporte({
          metodo: "POST",
          url: `${base}/nfse`,
          corpo: { [CAMPOS.envioDps]: codificarXml(xmlAssinado) },
          timeoutMs: TIMEOUT_ENVIO_MS,
        });
      } catch (e) {
        return { tipo: "indeterminada", motivo: mensagem(e) };
      }
      const o = obj(r.corpo);
      if (r.status >= 200 && r.status < 300 && typeof o.chaveAcesso === "string") {
        const b64 = o[CAMPOS.retornoNfse];
        let nfseXml = "";
        try {
          if (typeof b64 === "string") nfseXml = decodificarXml(b64);
        } catch {
          // a chave basta; o XML pode ser obtido depois por consultarNfse
        }
        return {
          tipo: "autorizada",
          chaveAcesso: o.chaveAcesso,
          nfseXml,
          alertas: Array.isArray(o.alertas) ? o.alertas : [],
        };
      }
      if (r.status >= 400 && r.status < 500) return { tipo: "rejeitada", erros: errosDe(r.corpo) };
      return { tipo: "indeterminada", motivo: `HTTP ${r.status}: ${JSON.stringify(r.corpo)}` };
    },

    async consultarDps(idDps: string): Promise<{ existe: false } | { existe: true; chaveAcesso: string }> {
      // A consulta espera só os 42 números do Id, sem o prefixo "DPS" (E2400).
      const url = `${base}/dps/${idDps.replace(/^DPS/, "")}`;
      const h = await transporte({ metodo: "HEAD", url, timeoutMs: TIMEOUT_CONSULTA_MS });
      if (h.status === 404) return { existe: false };
      if (h.status !== 200) throw new Error(`Consulta da DPS: HTTP ${h.status}`);
      const g = await transporte({ metodo: "GET", url, timeoutMs: TIMEOUT_CONSULTA_MS });
      const chave = obj(g.corpo).chaveAcesso;
      if (typeof chave !== "string") throw new Error("Consulta da DPS sem chave de acesso.");
      return { existe: true, chaveAcesso: chave };
    },

    async consultarNfse(chave: string): Promise<{ nfseXml: string }> {
      const r = await transporte({ metodo: "GET", url: `${base}/nfse/${chave}`, timeoutMs: TIMEOUT_CONSULTA_MS });
      const b64 = obj(r.corpo)[CAMPOS.retornoNfse];
      if (r.status !== 200 || typeof b64 !== "string") throw new Error(`Consulta da NFS-e: HTTP ${r.status}`);
      return { nfseXml: decodificarXml(b64) };
    },

    async registrarEvento(
      chave: string,
      xmlAssinado: string,
    ): Promise<
      | { tipo: "registrado"; eventoXml: string }
      | { tipo: "rejeitado"; erros: ErroApi[] }
      | { tipo: "indeterminado"; motivo: string }
    > {
      conferirAmbiente(xmlAssinado);
      let r: Awaited<ReturnType<Transporte>>;
      try {
        r = await transporte({
          metodo: "POST",
          url: `${base}/nfse/${chave}/eventos`,
          corpo: { [CAMPOS.envioEvento]: codificarXml(xmlAssinado) },
          timeoutMs: TIMEOUT_ENVIO_MS,
        });
      } catch (e) {
        return { tipo: "indeterminado", motivo: mensagem(e) };
      }
      if (r.status >= 200 && r.status < 300) {
        const b64 = obj(r.corpo)[CAMPOS.retornoEvento];
        let eventoXml = "";
        try {
          if (typeof b64 === "string") eventoXml = decodificarXml(b64);
        } catch {
          // registrado; o XML do evento pode ser consultado depois
        }
        return { tipo: "registrado", eventoXml };
      }
      if (r.status >= 400 && r.status < 500) return { tipo: "rejeitado", erros: errosDe(r.corpo) };
      return { tipo: "indeterminado", motivo: `HTTP ${r.status}: ${JSON.stringify(r.corpo)}` };
    },

    async baixarDanfse(chave: string): Promise<Buffer> {
      const r = await transporte({ metodo: "GET", url: `${URLS[ambiente].danfse}/${chave}`, timeoutMs: TIMEOUT_CONSULTA_MS });
      if (r.status !== 200 || !r.bytes?.length) throw new Error(`DANFSe: HTTP ${r.status}`);
      return r.bytes;
    },
  };
}

export type ClienteSefin = ReturnType<typeof criarClienteSefin>;

/**
 * Emite sem duplicar: se o resultado for indeterminado (timeout/rede), consulta a DPS antes de
 * qualquer reenvio; se ela já virou NFS-e, recupera; se não existe, reenvia o MESMO XML uma vez.
 */
export async function emitirComSeguranca(cliente: ClienteSefin, idDps: string, xmlAssinado: string): Promise<ResultadoEmissao> {
  const primeira = await cliente.emitir(xmlAssinado);
  if (primeira.tipo !== "indeterminada") return primeira;

  const antes = await recuperarPelaDps(cliente, idDps);
  if (antes.tipo === "erro") return { tipo: "indeterminada", motivo: `${primeira.motivo}; consulta da DPS falhou: ${antes.motivo}` };
  if (antes.tipo === "autorizada") return antes;

  const segunda = await cliente.emitir(xmlAssinado);
  if (segunda.tipo !== "rejeitada") return segunda;

  // O 1º envio pode ter sido processado depois da consulta (ex.: "DPS já existente"): reconsultar.
  const depois = await recuperarPelaDps(cliente, idDps);
  if (depois.tipo === "autorizada") return depois;
  if (depois.tipo === "erro") return { tipo: "indeterminada", motivo: `reenvio rejeitado e reconsulta falhou: ${depois.motivo}` };
  return segunda;
}

async function recuperarPelaDps(
  cliente: ClienteSefin,
  idDps: string,
): Promise<Extract<ResultadoEmissao, { tipo: "autorizada" }> | { tipo: "inexistente" } | { tipo: "erro"; motivo: string }> {
  let consulta: Awaited<ReturnType<ClienteSefin["consultarDps"]>>;
  try {
    consulta = await cliente.consultarDps(idDps);
  } catch (e) {
    return { tipo: "erro", motivo: mensagem(e) };
  }
  if (!consulta.existe) return { tipo: "inexistente" };
  try {
    const { nfseXml } = await cliente.consultarNfse(consulta.chaveAcesso);
    return { tipo: "autorizada", chaveAcesso: consulta.chaveAcesso, nfseXml, alertas: [] };
  } catch {
    return { tipo: "autorizada", chaveAcesso: consulta.chaveAcesso, nfseXml: "", alertas: [] };
  }
}
