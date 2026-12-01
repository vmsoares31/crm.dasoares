import { describe, expect, it } from "vitest";

import { ALIQUOTAS_NOMINAIS, aliquotaNominalSimples, bloqueioEmissao, opSimpNacDoRegime } from "@/domain/nfse-fiscal";

describe("nfse-fiscal", () => {
  it("alíquotas nominais da LC 123 (Anexos I a V)", () => {
    expect(ALIQUOTAS_NOMINAIS.III).toEqual([6, 11.2, 13.5, 16, 21, 33]);
    expect(ALIQUOTAS_NOMINAIS.V).toEqual([15.5, 18, 19.5, 20.5, 23, 30.5]);
    expect(ALIQUOTAS_NOMINAIS.I).toEqual([4, 7.3, 9.5, 10.7, 14.3, 19]);
    expect(ALIQUOTAS_NOMINAIS.II).toEqual([4.5, 7.8, 10, 11.2, 14.7, 30]);
    expect(ALIQUOTAS_NOMINAIS.IV).toEqual([4.5, 9, 10.2, 14, 22, 33]);
    expect(aliquotaNominalSimples("III", 1)).toBe(6);
    expect(aliquotaNominalSimples("III", 3)).toBe(13.5);
  });

  it("opSimpNac por regime", () => {
    expect(opSimpNacDoRegime("mei")).toBe(2);
    expect(opSimpNacDoRegime("simples_nacional")).toBe(3);
    expect(opSimpNacDoRegime("lucro_presumido")).toBe(1);
    expect(opSimpNacDoRegime("lucro_real")).toBe(1);
  });

  it("bloqueia Presumido/Real em São Paulo com o texto exato", () => {
    const msg = "Este prestador emite pela Nota Fiscal Paulistana.";
    expect(bloqueioEmissao({ regime: "lucro_presumido", codigoMunicipio: "3550308" })).toBe(msg);
    expect(bloqueioEmissao({ regime: "lucro_real", codigoMunicipio: "3550308" })).toBe(msg);
    expect(bloqueioEmissao({ regime: "simples_nacional", codigoMunicipio: "3550308" })).toBeNull();
    expect(bloqueioEmissao({ regime: "lucro_presumido", codigoMunicipio: "3509502" })).toBeNull();
  });

  it("sem regime ou sem município → bloqueio pedindo o cadastro", () => {
    expect(bloqueioEmissao({ regime: null, codigoMunicipio: "3550308" })).toMatch(/regime tributário/);
    expect(bloqueioEmissao({ regime: "simples_nacional", codigoMunicipio: null })).toMatch(/município/);
  });
});
