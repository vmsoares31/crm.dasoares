// Regras fiscais puras da NFS-e: alíquotas nominais do Simples, opSimpNac e bloqueios de emissão.

export type AnexoSimples = "I" | "II" | "III" | "IV" | "V";
export type FaixaSimples = 1 | 2 | 3 | 4 | 5 | 6;
export type Regime = "mei" | "simples_nacional" | "lucro_presumido" | "lucro_real";

export const MUNICIPIO_SAO_PAULO = "3550308";

type Seis = readonly [number, number, number, number, number, number];

/** Alíquotas nominais (%) por faixa — LC 123/2006, Anexos I a V (redação da LC 155/2016). */
export const ALIQUOTAS_NOMINAIS: Record<AnexoSimples, Seis> = {
  I: [4, 7.3, 9.5, 10.7, 14.3, 19],
  II: [4.5, 7.8, 10, 11.2, 14.7, 30],
  III: [6, 11.2, 13.5, 16, 21, 33],
  IV: [4.5, 9, 10.2, 14, 22, 33],
  V: [15.5, 18, 19.5, 20.5, 23, 30.5],
};

export function aliquotaNominalSimples(anexo: AnexoSimples, faixa: FaixaSimples): number {
  return ALIQUOTAS_NOMINAIS[anexo][faixa - 1];
}

/** opSimpNac da DPS: 1 não optante, 2 MEI, 3 ME/EPP. */
export function opSimpNacDoRegime(regime: Regime): 1 | 2 | 3 {
  if (regime === "mei") return 2;
  if (regime === "simples_nacional") return 3;
  return 1;
}

/** Motivo que impede a emissão pelo emissor nacional, ou null. */
export function bloqueioEmissao(p: { regime: Regime | null; codigoMunicipio: string | null }): string | null {
  if (!p.regime) return "Cadastre o regime tributário do prestador antes de emitir.";
  if (!p.codigoMunicipio) return "Cadastre o código IBGE do município do prestador antes de emitir.";
  if ((p.regime === "lucro_presumido" || p.regime === "lucro_real") && p.codigoMunicipio === MUNICIPIO_SAO_PAULO) {
    return "Este prestador emite pela Nota Fiscal Paulistana.";
  }
  return null;
}
