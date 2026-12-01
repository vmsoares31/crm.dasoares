import { describe, expect, it } from "vitest";

import { codificarXml, criarClienteSefin, decodificarXml, emitirComSeguranca, type Transporte } from "@/lib/nfse/cliente-api";
import { URLS } from "@/lib/nfse/protocolo";

const XML_HOMOLOG = '<DPS xmlns="http://www.sped.fazenda.gov.br/nfse"><infDPS Id="DPS355030821122233300018100001000000000000042"><tpAmb>2</tpAmb></infDPS></DPS>';
const XML_PROD = XML_HOMOLOG.replace("<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>");
const CHAVE = "3".repeat(50);
const ID_DPS = "DPS355030821122233300018100001000000000000042";
const PED = "<pedRegEvento><infPedReg><tpAmb>2</tpAmb></infPedReg></pedRegEvento>";

type Req = Parameters<Transporte>[0];

/** Transporte falso: responde pela ordem da fila e registra as requisições. */
function falso(respostas: (Awaited<ReturnType<Transporte>> | Error)[]) {
  const reqs: Req[] = [];
  const t: Transporte = async (req) => {
    reqs.push(req);
    const r = respostas.shift();
    if (!r) throw new Error("sem resposta configurada");
    if (r instanceof Error) throw r;
    return r;
  };
  return { t, reqs, posts: () => reqs.filter((r) => r.metodo === "POST") };
}

const autorizadaResp = () => ({ status: 201, corpo: { chaveAcesso: CHAVE, idDps: ID_DPS, nfseXmlGZipB64: codificarXml("<NFSe>ok</NFSe>"), alertas: [] } });

describe("codificação", () => {
  it("codificar/decodificar é ida e volta com acentos", () => {
    expect(decodificarXml(codificarXml("<a>ção</a>"))).toBe("<a>ção</a>");
  });
});

describe("criarClienteSefin.emitir", () => {
  it("201 com chaveAcesso → autorizada, com o XML da NFS-e decodificado", async () => {
    const f = falso([autorizadaResp()]);
    const r = await criarClienteSefin("homologacao", f.t).emitir(XML_HOMOLOG);
    expect(r).toEqual({ tipo: "autorizada", chaveAcesso: CHAVE, nfseXml: "<NFSe>ok</NFSe>", alertas: [] });
    expect(f.reqs[0].url).toBe(`${URLS.homologacao.sefin}/nfse`);
    expect(decodificarXml((f.reqs[0].corpo as { dpsXmlGZipB64: string }).dpsXmlGZipB64)).toBe(XML_HOMOLOG);
  });

  it("400 com erros → rejeitada com código e descrição", async () => {
    const f = falso([{ status: 400, corpo: { erros: [{ codigo: "E0123", descricao: "Código inválido" }] } }]);
    expect(await criarClienteSefin("homologacao", f.t).emitir(XML_HOMOLOG)).toEqual({
      tipo: "rejeitada",
      erros: [{ codigo: "E0123", descricao: "Código inválido" }],
    });
  });

  it("aceita Erros/Codigo/Descricao com maiúscula", async () => {
    const f = falso([{ status: 400, corpo: { Erros: [{ Codigo: "E1", Descricao: "x" }] } }]);
    expect(await criarClienteSefin("homologacao", f.t).emitir(XML_HOMOLOG)).toEqual({ tipo: "rejeitada", erros: [{ codigo: "E1", descricao: "x" }] });
  });

  it("erro no singular (ResponseErro da SEFIN) → rejeitada com código e descrição", async () => {
    const f = falso([{ status: 400, corpo: { tipoAmbiente: 2, erro: { codigo: "E2400", descricao: "Identificador mal formado." } } }]);
    expect(await criarClienteSefin("homologacao", f.t).emitir(XML_HOMOLOG)).toEqual({
      tipo: "rejeitada",
      erros: [{ codigo: "E2400", descricao: "Identificador mal formado." }],
    });
  });

  it("timeout/erro de rede → indeterminada (nunca rejeitada)", async () => {
    const f = falso([new Error("The operation was aborted due to timeout")]);
    const r = await criarClienteSefin("homologacao", f.t).emitir(XML_HOMOLOG);
    expect(r.tipo).toBe("indeterminada");
  });

  it("5xx → indeterminada", async () => {
    const f = falso([{ status: 503, corpo: "Service Unavailable" }]);
    expect((await criarClienteSefin("homologacao", f.t).emitir(XML_HOMOLOG)).tipo).toBe("indeterminada");
  });

  it("XML com tpAmb 1 num cliente de homologação → erro local, nenhum POST", async () => {
    const f = falso([autorizadaResp()]);
    await expect(criarClienteSefin("homologacao", f.t).emitir(XML_PROD)).rejects.toThrow(/ambiente/i);
    expect(f.reqs).toHaveLength(0);
  });
});

describe("emitirComSeguranca", () => {
  it("indeterminada e consultarDps acha → autorizada sem 2º POST", async () => {
    const f = falso([
      new Error("timeout"),
      { status: 200, corpo: null },
      { status: 200, corpo: { chaveAcesso: CHAVE } },
      { status: 200, corpo: { nfseXmlGZipB64: codificarXml("<NFSe>rec</NFSe>") } },
    ]);
    const r = await emitirComSeguranca(criarClienteSefin("homologacao", f.t), ID_DPS, XML_HOMOLOG);
    expect(r).toMatchObject({ tipo: "autorizada", chaveAcesso: CHAVE, nfseXml: "<NFSe>rec</NFSe>" });
    expect(f.posts()).toHaveLength(1);
    expect(f.reqs[1]).toMatchObject({ metodo: "HEAD", url: `${URLS.homologacao.sefin}/dps/355030821122233300018100001000000000000042` });
  });

  it("indeterminada e consultarDps não acha → reenvia o mesmo XML uma vez", async () => {
    const f = falso([new Error("timeout"), { status: 404, corpo: null }, autorizadaResp()]);
    const r = await emitirComSeguranca(criarClienteSefin("homologacao", f.t), ID_DPS, XML_HOMOLOG);
    expect(r.tipo).toBe("autorizada");
    expect(f.posts()).toHaveLength(2);
    expect(f.posts()[0].corpo).toEqual(f.posts()[1].corpo);
  });

  it("indeterminada e a consulta também falha → continua indeterminada, sem reenviar", async () => {
    const f = falso([new Error("timeout"), new Error("timeout")]);
    const r = await emitirComSeguranca(criarClienteSefin("homologacao", f.t), ID_DPS, XML_HOMOLOG);
    expect(r.tipo).toBe("indeterminada");
    expect(f.posts()).toHaveLength(1);
  });

  it("timeout, DPS ainda não visível, reenvio rejeitado (duplicada) e DPS existe na reconsulta → autorizada", async () => {
    const f = falso([
      new Error("timeout"),
      { status: 404, corpo: null },
      { status: 400, corpo: { erros: [{ codigo: "E0014", descricao: "DPS já existente" }] } },
      { status: 200, corpo: null },
      { status: 200, corpo: { chaveAcesso: CHAVE } },
      { status: 200, corpo: { nfseXmlGZipB64: codificarXml("<NFSe>rec</NFSe>") } },
    ]);
    const r = await emitirComSeguranca(criarClienteSefin("homologacao", f.t), ID_DPS, XML_HOMOLOG);
    expect(r).toMatchObject({ tipo: "autorizada", chaveAcesso: CHAVE });
    expect(f.posts()).toHaveLength(2);
  });

  it("reenvio rejeitado e a reconsulta falha → indeterminada (não rejeitada)", async () => {
    const f = falso([
      new Error("timeout"),
      { status: 404, corpo: null },
      { status: 400, corpo: { erros: [{ codigo: "E0014", descricao: "DPS já existente" }] } },
      new Error("timeout"),
    ]);
    expect((await emitirComSeguranca(criarClienteSefin("homologacao", f.t), ID_DPS, XML_HOMOLOG)).tipo).toBe("indeterminada");
  });

  it("autorizada com XML de retorno corrompido mantém a chave", async () => {
    const f = falso([{ status: 201, corpo: { chaveAcesso: CHAVE, nfseXmlGZipB64: "não-é-gzip" } }]);
    expect(await criarClienteSefin("homologacao", f.t).emitir(XML_HOMOLOG)).toMatchObject({ tipo: "autorizada", chaveAcesso: CHAVE, nfseXml: "" });
  });

  it("rejeitada não consulta nem reenvia", async () => {
    const f = falso([{ status: 400, corpo: { erros: [{ codigo: "E1", descricao: "x" }] } }]);
    expect((await emitirComSeguranca(criarClienteSefin("homologacao", f.t), ID_DPS, XML_HOMOLOG)).tipo).toBe("rejeitada");
    expect(f.reqs).toHaveLength(1);
  });
});

describe("eventos e DANFSe", () => {
  it("registrarEvento envia o pedido codificado para /nfse/{chave}/eventos", async () => {
    const f = falso([{ status: 201, corpo: { eventoXmlGZipB64: codificarXml("<evento/>") } }]);
    const r = await criarClienteSefin("homologacao", f.t).registrarEvento(CHAVE, PED);
    expect(r).toEqual({ tipo: "registrado", eventoXml: "<evento/>" });
    expect(f.reqs[0].url).toBe(`${URLS.homologacao.sefin}/nfse/${CHAVE}/eventos`);
    expect(decodificarXml((f.reqs[0].corpo as { pedidoRegistroEventoXmlGZipB64: string }).pedidoRegistroEventoXmlGZipB64)).toBe(PED);
  });

  it("registrarEvento rejeitado com erro em lista (formato real da SEFIN) traz código e descrição", async () => {
    const f = falso([{ status: 400, corpo: { tipoAmbiente: 2, erro: [{ codigo: "E0813", descricao: "Autor inválido" }] } }]);
    expect(await criarClienteSefin("homologacao", f.t).registrarEvento(CHAVE, PED)).toEqual({
      tipo: "rejeitado",
      erros: [{ codigo: "E0813", descricao: "Autor inválido" }],
    });
  });

  it("registrarEvento com tpAmb de outro ambiente → erro local, nenhum POST", async () => {
    const f = falso([]);
    await expect(
      criarClienteSefin("homologacao", f.t).registrarEvento(CHAVE, "<pedRegEvento><infPedReg><tpAmb>1</tpAmb></infPedReg></pedRegEvento>"),
    ).rejects.toThrow(/ambiente/i);
    expect(f.reqs).toHaveLength(0);
  });

  it("registrarEvento com 5xx ou erro de rede → indeterminado", async () => {
    const xml = "<pedRegEvento><infPedReg><tpAmb>2</tpAmb></infPedReg></pedRegEvento>";
    const f1 = falso([{ status: 502, corpo: "Bad Gateway" }]);
    expect((await criarClienteSefin("homologacao", f1.t).registrarEvento(CHAVE, xml)).tipo).toBe("indeterminado");
    const f2 = falso([new Error("timeout")]);
    expect((await criarClienteSefin("homologacao", f2.t).registrarEvento(CHAVE, xml)).tipo).toBe("indeterminado");
  });

  it("baixarDanfse usa a URL do ADN do ambiente e devolve os bytes", async () => {
    const f = falso([{ status: 200, corpo: null, bytes: Buffer.from("%PDF") }]);
    expect((await criarClienteSefin("homologacao", f.t).baixarDanfse(CHAVE)).toString()).toBe("%PDF");
    expect(f.reqs[0].url).toBe(`${URLS.homologacao.danfse}/${CHAVE}`);
  });
});

describe("URLs", () => {
  it("homologação aponta para a produção restrita", () => {
    expect(URLS.homologacao.sefin).toBe("https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional");
    expect(URLS.producao.sefin).toBe("https://sefin.nfse.gov.br/SefinNacional");
  });
});
