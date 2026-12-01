import { describe, expect, it } from "vitest";

import { confirmacaoAmbienteValida, parametrosFiscaisSchema } from "@/domain/nfse-schemas";

describe("parametrosFiscaisSchema", () => {
  const base = { codigo_municipio_ibge: "3550308", inscricao_municipal: "", serie_dps: "1", reg_ap_trib_sn: "1" };

  it("Simples exige anexo e faixa", () => {
    expect(parametrosFiscaisSchema.safeParse({ ...base, regime: "simples_nacional" }).success).toBe(false);
    const r = parametrosFiscaisSchema.safeParse({ ...base, regime: "simples_nacional", simples_anexo: "III", simples_faixa: "3" });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ simples_anexo: "III", simples_faixa: 3, reg_ap_trib_sn: 1 });
  });

  it("fora do Simples, anexo e faixa viram null", () => {
    const r = parametrosFiscaisSchema.parse({ ...base, regime: "lucro_presumido", simples_anexo: "III", simples_faixa: "3" });
    expect(r.simples_anexo).toBeNull();
    expect(r.simples_faixa).toBeNull();
  });

  it("município com 7 dígitos e série com 1 a 5 dígitos", () => {
    expect(parametrosFiscaisSchema.safeParse({ ...base, regime: "mei", codigo_municipio_ibge: "355030" }).success).toBe(false);
    expect(parametrosFiscaisSchema.safeParse({ ...base, regime: "mei", serie_dps: "123456" }).success).toBe(false);
    expect(parametrosFiscaisSchema.safeParse({ ...base, regime: "mei", serie_dps: "A1" }).success).toBe(false);
    expect(parametrosFiscaisSchema.safeParse({ ...base, regime: "mei", serie_dps: "" }).success).toBe(false);
  });
});

describe("confirmacaoAmbienteValida", () => {
  it("troca para produção exige 'PRODUÇÃO' digitado", () => {
    expect(confirmacaoAmbienteValida("producao", "producao")).toBe(false);
    expect(confirmacaoAmbienteValida("producao", "PRODUÇÃO")).toBe(true);
    expect(confirmacaoAmbienteValida("producao", " PRODUÇÃO ")).toBe(true);
    expect(confirmacaoAmbienteValida("homologacao", "")).toBe(true);
  });
});
