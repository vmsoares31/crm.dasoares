import { describe, expect, it } from "vitest";

import type { DadosNota } from "@/domain/nfse-nota";
import { carregarCertificado } from "@/lib/nfse/certificado";
import type { ClienteSefin, ResultadoEmissao } from "@/lib/nfse/cliente-api";
import { cancelarNota, emitirNota, marcarCanceladaNoPortal, type DepsEmissao, type NotaRegistro } from "@/lib/nfse/servico-emissao";
import type { Ambiente } from "@/lib/nfse/tipos";

import { gerarPfxTeste } from "./helpers/pfx-teste";

const CHAVE = "355030822" + "12345678000195" + "1".repeat(27);
const cert = carregarCertificado(gerarPfxTeste(), "1234");

function dados(prestadorCliente = false): DadosNota {
  return {
    prestador: {
      tipo: prestadorCliente ? "cliente" : "escritorio", clienteId: prestadorCliente ? "c1" : null,
      cnpj: prestadorCliente ? "37781049000139" : "12345678000195", inscricaoMunicipal: null, regime: "simples_nacional",
      codigoMunicipio: "3550308", simplesAnexo: "III", simplesFaixa: 1, regApTribSN: 1, serie: "1",
    },
    tomador: { documento: "66279139000124", nome: "Cliente X" },
    perfil: { c_trib_nac: "171901", c_trib_mun: "001", c_nbs: "113022100", trib_issqn: 1, tp_ret_issqn: 1, aliquota_iss: null },
    descricao: "Serviços contábeis",
    valorCentavos: 100,
    competencia: "2026-11",
  };
}

const NFSE_OK = "<NFSe><CNPJ>12345678000195</CNPJ><vServ>1.00</vServ></NFSe>";

function cenario(o: {
  situacao: NotaRegistro["situacao"];
  ambiente?: Ambiente;
  n_dps?: number;
  serie?: string;
  prestadorCliente?: boolean;
  certificadoFalha?: string;
  dps_xml?: string;
  id_dps?: string;
  atualizadoHaMin?: number;
  nfseXmlRetorno?: string;
  antesDeReservar?: () => void;
}) {
  const AGORA = new Date("2026-12-01T15:00:00Z");
  const notas = new Map<string, NotaRegistro & Record<string, unknown>>();
  notas.set("n1", {
    id: "n1", ambiente: o.ambiente ?? "homologacao", situacao: o.situacao, dados: dados(o.prestadorCliente),
    serie: o.serie ?? null, n_dps: o.n_dps ?? null, id_dps: o.id_dps ?? null, dps_xml: o.dps_xml ?? null,
    chave_acesso: o.situacao === "autorizada" ? CHAVE : null,
    atualizado_em: new Date(AGORA.getTime() - (o.atualizadoHaMin ?? 0) * 60_000).toISOString(),
  });
  let versao = 0;
  const tocar = (n: Record<string, unknown>) => { n.atualizado_em = `v${++versao}`; };
  let ultimo = 0;
  let envios = 0;
  const enviados: string[] = [];
  const ambientes: Ambiente[] = [];
  const eventos: string[] = [];

  const fakeSefin = (amb: Ambiente): ClienteSefin =>
    ({
      async emitir(xml: string): Promise<ResultadoEmissao> {
        envios++;
        enviados.push(xml);
        ambientes.push(amb);
        await Promise.resolve();
        return { tipo: "autorizada", chaveAcesso: CHAVE, nfseXml: o.nfseXmlRetorno ?? NFSE_OK, alertas: [] };
      },
      async consultarDps() { return { existe: false as const }; },
      async consultarNfse() { return { nfseXml: NFSE_OK }; },
      async registrarEvento(_chave: string, xml: string) { eventos.push(xml); return { tipo: "registrado" as const, eventoXml: "<evento/>" }; },
      async baixarDanfse() { return Buffer.alloc(0); },
    }) as ClienteSefin;

  const deps: DepsEmissao = {
    repo: {
      async obter(id) { return { ...notas.get(id)! } as NotaRegistro; },
      async reservarEnvio(id, versaoLida) {
        o.antesDeReservar?.();
        const n = notas.get(id)!;
        if (n.atualizado_em !== versaoLida) return false;
        n.situacao = "enviando";
        tocar(n);
        return true;
      },
      async voltarSituacao(id, situacao) { const n = notas.get(id)!; n.situacao = situacao; tocar(n); },
      async gravarPreparo(id, p) { const n = notas.get(id)!; Object.assign(n, p); tocar(n); },
      async gravarResultado(id, r) {
        const n = notas.get(id)!;
        if (r.tipo === "autorizada") Object.assign(n, { situacao: "autorizada", chave_acesso: r.chaveAcesso });
        else n.situacao = r.tipo === "rejeitada" ? "rejeitada" : "pendente_verificacao";
        n.erros = r.tipo === "indeterminada" ? r.motivo : null;
        tocar(n);
      },
      async gravarCancelamento(id, via, motivo) { Object.assign(notas.get(id)!, { situacao: "cancelada", cancelamento_via: via, cancelamento_motivo: motivo }); },
    },
    async proximoNumero() { return ++ultimo; },
    async certificado() {
      if (o.certificadoFalha) throw new Error(o.certificadoFalha);
      return cert;
    },
    clienteSefin: (amb) => fakeSefin(amb),
    agora: () => AGORA,
  };
  return { deps, estado: (id: string) => notas.get(id)!, envios: () => envios, enviados, ambientesUsados: () => ambientes, eventos, notas };
}

describe("emitirNota", () => {
  it("emite: reserva, numera, assina, envia e grava autorizada com a chave", async () => {
    const c = cenario({ situacao: "rascunho" });
    expect(await emitirNota(c.deps, "n1")).toMatchObject({ tipo: "autorizada" });
    expect(c.estado("n1")).toMatchObject({ situacao: "autorizada", n_dps: 1, serie: "1", chave_acesso: CHAVE });
    expect(c.estado("n1").dps_xml).toContain("<pTotTribSN>6.00</pTotTribSN>");
    expect(c.estado("n1").dps_xml).toContain("<Signature");
    expect(c.estado("n1").id_dps).toBe("DPS355030821234567800019500001000000000000001");
  });

  it("duplo clique: a 2ª chamada não envia", async () => {
    const c = cenario({ situacao: "rascunho" });
    const [a, b] = await Promise.all([emitirNota(c.deps, "n1"), emitirNota(c.deps, "n1")]);
    expect([a.tipo, b.tipo].sort()).toEqual(["autorizada", "ja_enviada"]);
    expect(c.envios()).toBe(1);
  });

  it("usa o ambiente da nota", async () => {
    const c = cenario({ situacao: "rascunho", ambiente: "homologacao" });
    await emitirNota(c.deps, "n1");
    expect(c.ambientesUsados()).toEqual(["homologacao"]);
    expect(c.estado("n1").dps_xml).toContain("<tpAmb>2</tpAmb>");
  });

  it("rejeitada → reenvio reaproveita o mesmo n_dps", async () => {
    const c = cenario({ situacao: "rejeitada", n_dps: 5, serie: "1" });
    await emitirNota(c.deps, "n1");
    expect(c.estado("n1").n_dps).toBe(5);
  });

  it("certificado indisponível → erro claro, nota volta a rascunho sem envio", async () => {
    const c = cenario({ situacao: "rascunho", certificadoFalha: "Certificado do escritório não cadastrado." });
    await expect(emitirNota(c.deps, "n1")).rejects.toThrow("Certificado do escritório não cadastrado.");
    expect(c.estado("n1").situacao).toBe("rascunho");
    expect(c.envios()).toBe(0);
  });

  it("nota já autorizada → ja_enviada, sem envio", async () => {
    const c = cenario({ situacao: "autorizada" });
    expect(await emitirNota(c.deps, "n1")).toEqual({ tipo: "ja_enviada" });
    expect(c.envios()).toBe(0);
  });
});

describe("cancelamento", () => {
  it("cancelar nota de cliente pela API é recusado com orientação", async () => {
    const c = cenario({ situacao: "autorizada", prestadorCliente: true });
    expect(await cancelarNota(c.deps, "n1", "Erro na emissão da nota")).toEqual({
      ok: false,
      erro: "Notas de clientes são canceladas no portal. Use 'Marcar como cancelada no portal'.",
    });
  });

  it("cancelar nota do escritório registra o evento e grava cancelada via api", async () => {
    const c = cenario({ situacao: "autorizada" });
    expect(await cancelarNota(c.deps, "n1", "Erro na emissão da nota")).toEqual({ ok: true });
    expect(c.estado("n1")).toMatchObject({ situacao: "cancelada", cancelamento_via: "api" });
    expect(c.eventos[0]).toContain("<CNPJAutor>12345678000195</CNPJAutor>");
  });

  it("marcar como cancelada no portal só para nota de cliente autorizada", async () => {
    const cli = cenario({ situacao: "autorizada", prestadorCliente: true });
    expect(await marcarCanceladaNoPortal(cli.deps, "n1", "Cancelada pelo portal")).toEqual({ ok: true });
    expect(cli.estado("n1")).toMatchObject({ situacao: "cancelada", cancelamento_via: "portal" });
    const esc = cenario({ situacao: "autorizada" });
    expect((await marcarCanceladaNoPortal(esc.deps, "n1", "x")).ok).toBe(false);
  });
});

describe("emitirNota — concorrência e recuperação", () => {
  it("outra aba mexeu na nota entre a leitura e a reserva → ja_enviada, sem envio", async () => {
    let c: ReturnType<typeof cenario>;
    c = cenario({
      situacao: "rascunho",
      antesDeReservar: () => {
        const n = c.notas.get("n1")!;
        Object.assign(n, { situacao: "pendente_verificacao", dps_xml: "<DPS-da-outra-aba/>", atualizado_em: "outra" });
      },
    });
    expect(await emitirNota(c.deps, "n1")).toEqual({ tipo: "ja_enviada" });
    expect(c.envios()).toBe(0);
  });

  it("nota travada em 'enviando' há mais de 3 min é reenviada com o MESMO XML", async () => {
    const c = cenario({ situacao: "enviando", dps_xml: "<DPS-assinada/>", id_dps: "DPS1", n_dps: 1, serie: "1", atualizadoHaMin: 5 });
    expect((await emitirNota(c.deps, "n1")).tipo).toBe("autorizada");
    expect(c.enviados).toEqual(["<DPS-assinada/>"]);
  });

  it("nota em 'enviando' recente não é tocada", async () => {
    const c = cenario({ situacao: "enviando", dps_xml: "<DPS-assinada/>", id_dps: "DPS1", atualizadoHaMin: 1 });
    expect(await emitirNota(c.deps, "n1")).toEqual({ tipo: "ja_enviada" });
    expect(c.envios()).toBe(0);
  });

  it("NFS-e devolvida que não confere com a nota (outro valor) não é aceita como autorizada", async () => {
    const c = cenario({ situacao: "rascunho", nfseXmlRetorno: "<NFSe><CNPJ>12345678000195</CNPJ><vServ>999.00</vServ></NFSe>" });
    expect((await emitirNota(c.deps, "n1")).tipo).toBe("indeterminada");
    expect(c.estado("n1").situacao).toBe("pendente_verificacao");
    expect(String(c.estado("n1").erros)).toMatch(/não confere/);
  });
});
