import { describe, expect, it } from "vitest";

import { montarDadosDps, resumoNota, type DadosNota } from "@/domain/nfse-nota";

const escritorio = (): DadosNota => ({
  prestador: {
    tipo: "escritorio", clienteId: null, cnpj: "01496613000124", inscricaoMunicipal: null, regime: "simples_nacional",
    codigoMunicipio: "3550308", simplesAnexo: "III", simplesFaixa: 3, regApTribSN: 1, serie: "1",
  },
  tomador: { documento: "66279139000124", nome: "Cliente X" },
  perfil: { c_trib_nac: "171901", c_trib_mun: "001", c_nbs: "113022100", trib_issqn: 1, tp_ret_issqn: 1, aliquota_iss: null },
  descricao: "Serviços contábeis",
  valorCentavos: 100,
  competencia: "2026-11",
});
const p = { ambiente: "producao" as const, numero: 7, emitidaEm: new Date("2026-12-01T15:00:00Z") };

describe("montarDadosDps", () => {
  it("Simples Anexo III faixa 3 → opSimpNac 3 e percentual 13,5", () => {
    const d = montarDadosDps(escritorio(), p);
    expect(d.prestador).toMatchObject({ cnpj: "01496613000124", opSimpNac: 3, regApTribSN: 1, regEspTrib: 0 });
    expect(d.valores).toMatchObject({ servicoCentavos: 100, tribIssqn: 1, tpRetIssqn: 1, percentualTributosSN: 13.5 });
    expect(d).toMatchObject({ ambiente: "producao", numero: 7, serie: "1", competencia: "2026-11", codigoMunicipioEmissor: "3550308" });
    expect(d.servico).toMatchObject({ cTribNac: "171901", cTribMun: "001", cNBS: "113022100", codigoMunicipioPrestacao: "3550308", descricao: "Serviços contábeis" });
    expect(d.prestador.inscricaoMunicipal).toBeUndefined();
  });

  it("MEI → opSimpNac 2 e sem percentual", () => {
    const n = escritorio();
    n.prestador.regime = "mei";
    const d = montarDadosDps(n, p);
    expect(d.prestador.opSimpNac).toBe(2);
    expect(d.valores.percentualTributosSN).toBeUndefined();
  });

  it("Simples sem anexo/faixa → erro pedindo o cadastro", () => {
    const n = escritorio();
    n.prestador.simplesAnexo = null;
    expect(() => montarDadosDps(n, p)).toThrow(/Anexo e a faixa do Simples/);
  });

  it("Presumido em SP → bloqueio Nota Paulistana", () => {
    const n = escritorio();
    n.prestador.regime = "lucro_presumido";
    expect(() => montarDadosDps(n, p)).toThrow("Este prestador emite pela Nota Fiscal Paulistana.");
  });

  it("alíquota do ISS e retenção vêm do perfil", () => {
    const n = escritorio();
    n.perfil.aliquota_iss = 2;
    n.perfil.tp_ret_issqn = 2;
    expect(montarDadosDps(n, p).valores).toMatchObject({ aliquotaIss: 2, tpRetIssqn: 2 });
  });
});

describe("resumoNota", () => {
  it("usa a cópia gravada (perfil alterado depois não muda a nota)", () => {
    const n = escritorio();
    const copia = structuredClone(n);
    n.perfil.c_trib_nac = "999999";
    expect(resumoNota(copia).codigos).toContain("171901");
    expect(resumoNota(copia).tomador).toContain("Cliente X");
  });
});
