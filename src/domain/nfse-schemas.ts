import { z } from "zod";

import type { AnexoSimples, FaixaSimples } from "./nfse-fiscal";

const texto = z.string().trim();

const REGIMES = ["mei", "simples_nacional", "lucro_presumido", "lucro_real"] as const;
const ANEXOS = ["I", "II", "III", "IV", "V"] as const;

/** Parâmetros fiscais do prestador (escritório ou cliente). */
export const parametrosFiscaisSchema = z
  .object({
    regime: z.enum(REGIMES, { error: "Selecione o regime tributário." }),
    codigo_municipio_ibge: texto.regex(/^[0-9]{7}$/, "Código IBGE do município deve ter 7 dígitos."),
    inscricao_municipal: texto.default(""),
    serie_dps: texto.regex(/^[0-9]{1,5}$/, "Série deve ter de 1 a 5 dígitos."),
    simples_anexo: z.enum(ANEXOS).optional().or(z.literal("")),
    simples_faixa: texto.optional(),
    reg_ap_trib_sn: texto.default("1").transform(Number).pipe(z.union([z.literal(1), z.literal(2), z.literal(3)], { error: "Regime de apuração inválido." })),
  })
  .superRefine((v, ctx) => {
    if (v.regime !== "simples_nacional") return;
    if (!v.simples_anexo) ctx.addIssue({ code: "custom", path: ["simples_anexo"], message: "Informe o Anexo do Simples." });
    const f = Number(v.simples_faixa);
    if (!Number.isInteger(f) || f < 1 || f > 6) ctx.addIssue({ code: "custom", path: ["simples_faixa"], message: "Informe a faixa do Simples (1 a 6)." });
  })
  .transform((v) => {
    const simples = v.regime === "simples_nacional";
    return {
      regime: v.regime,
      codigo_municipio_ibge: v.codigo_municipio_ibge,
      inscricao_municipal: v.inscricao_municipal,
      serie_dps: v.serie_dps,
      reg_ap_trib_sn: v.reg_ap_trib_sn,
      simples_anexo: simples ? ((v.simples_anexo || null) as AnexoSimples | null) : null,
      simples_faixa: simples ? (Number(v.simples_faixa) as FaixaSimples) : null,
    };
  });
export type ParametrosFiscais = z.infer<typeof parametrosFiscaisSchema>;

/** A troca para produção exige a palavra PRODUÇÃO digitada. */
export function confirmacaoAmbienteValida(destino: "homologacao" | "producao", texto: string): boolean {
  return destino === "homologacao" || texto.trim() === "PRODUÇÃO";
}
