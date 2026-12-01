import { describe, expect, it } from "vitest";

import { montarDps, montarIdDps } from "@/lib/nfse/montar-dps";
import { leiautePara } from "@/lib/nfse/protocolo";
import { validarXsd } from "@/lib/nfse/validar-xsd";

import { dadosEscritorio, dadosProcuracao } from "./fixtures-dps";

describe("montarIdDps", () => {
  it("Id com 45 caracteres no formato DPS+mun+tipo+insc+serie+numero", () => {
    const id = montarIdDps({
      codigoMunicipioEmissor: "3550308",
      prestador: { cnpj: "12345678000195", opSimpNac: 3, regEspTrib: 0 },
      serie: "1",
      numero: 42,
    });
    expect(id).toBe("DPS355030821234567800019500001000000000000042");
    expect(id).toHaveLength(45);
  });
});

describe("montarDps", () => {
  it("DPS do escritório valida no XSD", async () => {
    expect(await validarXsd(montarDps(dadosEscritorio()).xml, "DPS")).toEqual({ valido: true });
  });

  it("DPS com prestador ≠ certificado (procuração) valida e mantém o CNPJ do prestador", async () => {
    const { xml } = montarDps(dadosProcuracao());
    expect(xml).toContain(`<prest><CNPJ>${dadosProcuracao().prestador.cnpj}</CNPJ>`);
    expect(await validarXsd(xml, "DPS")).toEqual({ valido: true });
  });

  it("começa com a declaração XML UTF-8 (E1229)", () => {
    expect(montarDps(dadosEscritorio()).xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><DPS ')).toBe(true);
  });

  it("ME/EPP (opSimpNac 3) informa pTotTribSN, nunca indTotTrib (E0712)", async () => {
    const { xml } = montarDps(dadosEscritorio());
    expect(xml).toContain("<totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>");
    expect(xml).not.toContain("indTotTrib");
    expect(await validarXsd(xml, "DPS")).toEqual({ valido: true });
  });

  it("ME/EPP sem percentual de tributos do Simples → erro local", () => {
    const d = dadosEscritorio();
    delete d.valores.percentualTributosSN;
    expect(() => montarDps(d)).toThrow(/tributos do Simples/);
  });

  it("não optante informa indTotTrib 0", () => {
    const d = dadosEscritorio();
    d.prestador.opSimpNac = 1;
    expect(montarDps(d).xml).toContain("<totTrib><indTotTrib>0</indTotTrib></totTrib>");
  });

  it("data de competência completa vai como está no dCompet", async () => {
    const d = dadosEscritorio();
    d.competencia = "2026-11-15";
    const { xml } = montarDps(d);
    expect(xml).toContain("<dCompet>2026-11-15</dCompet>");
    expect(await validarXsd(xml, "DPS")).toEqual({ valido: true });
  });

  it("data de competência inexistente → erro local", () => {
    const d = dadosEscritorio();
    d.competencia = "2026-02-30";
    expect(() => montarDps(d)).toThrow(/competência/i);
  });

  it("valor em centavos sai com ponto e 2 casas", () => {
    expect(montarDps(dadosEscritorio()).xml).toContain("<vServ>200.58</vServ>");
  });

  it("competência 2026-11 sai como dCompet 2026-11-01 e tpAmb 2", () => {
    const { xml } = montarDps(dadosEscritorio());
    expect(xml).toContain("<dCompet>2026-11-01</dCompet>");
    expect(xml).toContain("<tpAmb>2</tpAmb>");
  });

  it("dhEmi no fuso -03:00, 1 minuto antes de emitidaEm", () => {
    expect(montarDps(dadosEscritorio()).xml).toContain("<dhEmi>2026-12-01T12:59:00-03:00</dhEmi>");
  });

  it("escapa & < e aspas e continua válido", async () => {
    const d = dadosEscritorio();
    d.tomador.nome = `A & B <Ltda> "X"`;
    d.servico.descricao = "Honorários & extras";
    const { xml } = montarDps(d);
    expect(xml).toContain("A &amp; B &lt;Ltda&gt;");
    expect(await validarXsd(xml, "DPS")).toEqual({ valido: true });
  });

  it("sem ibscbs não há grupo IBSCBS; com ibscbs há e valida", async () => {
    expect(montarDps(dadosEscritorio()).xml).not.toContain("<IBSCBS>");
    const d = { ...dadosEscritorio(), ibscbs: { cst: "000", cClassTrib: "000001", cIndOp: "100301", indFinal: 0 as const } };
    const { xml } = montarDps(d);
    expect(xml).toContain("<IBSCBS>");
    expect(await validarXsd(xml, "DPS")).toEqual({ valido: true });
  });

  it("tomador CPF sai em <CPF>", async () => {
    const d = dadosEscritorio();
    d.tomador.documento = "52998224725";
    const { xml } = montarDps(d);
    expect(xml).toContain("<toma><CPF>52998224725</CPF>");
    expect(await validarXsd(xml, "DPS")).toEqual({ valido: true });
  });
});

describe("validarXsd", () => {
  it("acusa DPS inválida", async () => {
    const r = await validarXsd('<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"/>', "DPS");
    expect(r.valido).toBe(false);
  });
});

describe("leiaute de PRODUÇÃO (sem os campos da reforma)", () => {
  const DIA_ANTIGO = new Date("2026-12-01T15:00:00-03:00");
  const prod = () => ({ ...dadosEscritorio(), ambiente: "producao" as const, emitidaEm: DIA_ANTIGO });

  it("não envia finNFSe nem indDest e põe xDescServ antes de cNBS", () => {
    const d = prod();
    d.servico = { ...d.servico, cTribMun: "001", cNBS: "113022100" };
    const { xml } = montarDps(d);
    expect(xml).toContain("<tpAmb>1</tpAmb>");
    expect(xml).not.toContain("finNFSe");
    expect(xml).not.toContain("indDest");
    expect(xml).toMatch(/<cTribMun>001<\/cTribMun><xDescServ>[^<]+<\/xDescServ><cNBS>113022100<\/cNBS>/);
  });

  it("valida no XSD de produção (inclusive série '1')", async () => {
    const d = prod();
    d.servico = { ...d.servico, cTribMun: "001", cNBS: "113022100" };
    expect(await validarXsd(montarDps(d).xml, "DPS", "producao", DIA_ANTIGO)).toEqual({ valido: true });
  });

  it("o XML de homologação NÃO valida no XSD de produção (as versões são mesmo diferentes)", async () => {
    const r = await validarXsd(montarDps(dadosEscritorio()).xml.replace("<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>"), "DPS", "producao", DIA_ANTIGO);
    expect(r.valido).toBe(false);
  });

  it("homologação continua com o leiaute novo", () => {
    const { xml } = montarDps(dadosEscritorio());
    expect(xml).toContain("<finNFSe>0</finNFSe>");
    expect(xml).toContain("<indDest>0</indDest>");
  });
});

describe("virada do leiaute em produção (07/12/2026)", () => {
  it("produção usa o leiaute antigo até 06/12 e o novo a partir de 07/12 (horário de Brasília)", () => {
    expect(leiautePara("producao", new Date("2026-12-06T23:59:00-03:00"))).toBe("v101");
    expect(leiautePara("producao", new Date("2026-12-07T00:00:00-03:00"))).toBe("rtc");
    expect(leiautePara("homologacao", new Date("2026-12-01T12:00:00-03:00"))).toBe("rtc");
  });

  it("nota de produção emitida em 07/12 já sai com finNFSe/indDest e valida no XSD novo", async () => {
    const d = { ...dadosEscritorio(), ambiente: "producao" as const, emitidaEm: new Date("2026-12-07T10:00:00-03:00") };
    const { xml } = montarDps(d);
    expect(xml).toContain("<finNFSe>0</finNFSe>");
    expect(await validarXsd(xml.replace("<tpAmb>1</tpAmb>", "<tpAmb>2</tpAmb>"), "DPS", "homologacao")).toEqual({ valido: true });
    expect(await validarXsd(xml, "DPS", "producao", d.emitidaEm)).toEqual({ valido: true });
  });
});
