import { describe, expect, it } from "vitest";

import { conferirEnvioNota, confirmacaoAmbienteValida, dataCompetenciaSchema, parametrosFiscaisSchema, perfilAtividadeSchema, tomadorSchema, valorNotaSchema } from "@/domain/nfse-schemas";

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

  it("série da DPS só na faixa de sistema próprio (1 a 49999) — E0010", () => {
    const ok = { ...base, regime: "mei" };
    expect(parametrosFiscaisSchema.safeParse({ ...ok, serie_dps: "1" }).success).toBe(true);
    expect(parametrosFiscaisSchema.safeParse({ ...ok, serie_dps: "49999" }).success).toBe(true);
    expect(parametrosFiscaisSchema.safeParse({ ...ok, serie_dps: "70000" }).error?.issues[0].message).toMatch(/1 a 49999/);
    expect(parametrosFiscaisSchema.safeParse({ ...ok, serie_dps: "50000" }).success).toBe(false);
    expect(parametrosFiscaisSchema.safeParse({ ...ok, serie_dps: "0" }).success).toBe(false);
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

describe("perfilAtividadeSchema", () => {
  const ok = { nome: "Contabilidade", c_trib_nac: "171901", c_trib_mun: "001", c_nbs: "113022100", descricao_padrao: "Serviços contábeis", trib_issqn: "1", tp_ret_issqn: "1" };

  it("códigos com tamanho certo; NBS com pontuação é normalizada", () => {
    expect(perfilAtividadeSchema.safeParse(ok).success).toBe(true);
    expect(perfilAtividadeSchema.safeParse({ ...ok, c_trib_nac: "17190" }).success).toBe(false);
    expect(perfilAtividadeSchema.safeParse({ ...ok, c_trib_mun: "171901001" }).success).toBe(false);
    expect(perfilAtividadeSchema.safeParse({ ...ok, c_nbs: "1.1302.21.00" }).data?.c_nbs).toBe("113022100");
    expect(perfilAtividadeSchema.parse({ ...ok, c_trib_mun: "", c_nbs: "" })).toMatchObject({ c_trib_mun: null, c_nbs: null });
  });

  it("perfil padrão é sempre favorito", () => {
    const r = perfilAtividadeSchema.parse({ ...ok, padrao: "on" });
    expect(r.padrao).toBe(true);
    expect(r.favorito).toBe(true);
    expect(perfilAtividadeSchema.parse(ok)).toMatchObject({ padrao: false, favorito: false, trib_issqn: 1, tp_ret_issqn: 1, aliquota_iss: null });
  });

  it("alíquota de ISS opcional, com vírgula", () => {
    expect(perfilAtividadeSchema.parse({ ...ok, aliquota_iss: "2,5" }).aliquota_iss).toBe(2.5);
    expect(perfilAtividadeSchema.safeParse({ ...ok, aliquota_iss: "12" }).success).toBe(false);
  });
});

describe("tomadorSchema", () => {
  it("CNPJ inválido é recusado; com pontuação é normalizado", () => {
    expect(tomadorSchema.safeParse({ documento: "11.111.111/1111-11", nome: "X" }).success).toBe(false);
    expect(tomadorSchema.parse({ documento: "42.199.453/0001-39", nome: "X" }).documento).toBe("42199453000139");
    expect(tomadorSchema.parse({ documento: "529.982.247-25", nome: "Fulano" }).documento).toBe("52998224725");
  });
  it("nome obrigatório", () => {
    expect(tomadorSchema.safeParse({ documento: "42199453000139", nome: " " }).success).toBe(false);
  });
});

describe("valorNotaSchema", () => {
  it("'1.234,56' → 123456; '0' e '' recusados", () => {
    expect(valorNotaSchema.parse("1.234,56")).toBe(123456);
    expect(valorNotaSchema.parse("200,58")).toBe(20058);
    expect(valorNotaSchema.safeParse("0").success).toBe(false);
    expect(valorNotaSchema.safeParse("").success).toBe(false);
  });
});

describe("conferirEnvioNota", () => {
  const id = "3f2a9c1e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
  it("exige o id gerado no formulário (UUID) para não criar nota em dobro", () => {
    expect(conferirEnvioNota({ id_nota: "", ambiente_exibido: "homologacao" }, "homologacao")).toEqual({ erro: expect.stringMatching(/recarregue/i) });
    expect(conferirEnvioNota({ id_nota: "abc", ambiente_exibido: "homologacao" }, "homologacao")).toEqual({ erro: expect.stringMatching(/recarregue/i) });
    expect(conferirEnvioNota({ id_nota: id, ambiente_exibido: "homologacao" }, "homologacao")).toEqual({ id });
  });
  it("recusa quando o ambiente mudou depois que a tela foi aberta", () => {
    expect(conferirEnvioNota({ id_nota: id, ambiente_exibido: "homologacao" }, "producao")).toEqual({
      erro: "O ambiente de emissão mudou para PRODUÇÃO depois que esta tela foi aberta. Recarregue a página e confira antes de emitir.",
    });
  });
});

describe("dataCompetenciaSchema", () => {
  const hoje = "2026-12-01";
  it("aceita data até hoje", () => {
    expect(dataCompetenciaSchema(hoje).parse("2026-11-15")).toBe("2026-11-15");
    expect(dataCompetenciaSchema(hoje).parse("2026-12-01")).toBe("2026-12-01");
  });
  it("recusa data futura, inexistente ou vazia", () => {
    expect(dataCompetenciaSchema(hoje).safeParse("2026-12-02").error?.issues[0].message).toMatch(/futura/);
    expect(dataCompetenciaSchema(hoje).safeParse("2026-02-30").success).toBe(false);
    expect(dataCompetenciaSchema(hoje).safeParse("").success).toBe(false);
    expect(dataCompetenciaSchema(hoje).safeParse("2026-11").success).toBe(false);
  });
});
