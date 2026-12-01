import { z } from "zod";

import { parseBRL } from "./dinheiro";
import { cnpjValido, cpfValido, somenteDigitos } from "./documentos";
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
    // 1–49999: faixa de sistema próprio (API). 50000–69999 é do app e 70000–79999 do portal web (rejeição E0010).
    serie_dps: texto
      .regex(/^[0-9]{1,5}$/, "Série deve ter de 1 a 5 dígitos.")
      .refine((v) => Number(v) >= 1 && Number(v) <= 49999, "Série da DPS deve estar entre 1 a 49999 (faixa de sistema próprio; 70000+ é do portal)."),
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

const opcional = (re: RegExp, msg: string) =>
  texto
    .optional()
    .transform((v) => (v ? somenteDigitos(v) : ""))
    .refine((v) => v === "" || re.test(v), msg)
    .transform((v) => (v === "" ? null : v));

const marcado = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

/** Perfil de atividade (códigos fiscais padrão do serviço). */
export const perfilAtividadeSchema = z
  .object({
    nome: texto.min(1, "Informe o nome do perfil."),
    c_trib_nac: texto.transform(somenteDigitos).refine((v) => /^[0-9]{6}$/.test(v), "Código de tributação nacional deve ter 6 dígitos."),
    c_trib_mun: opcional(/^[0-9]{3}$/, "Código complementar municipal deve ter 3 dígitos."),
    c_nbs: opcional(/^[0-9]{9}$/, "Item NBS deve ter 9 dígitos."),
    descricao_padrao: texto.min(1, "Informe a descrição padrão do serviço."),
    trib_issqn: texto.default("1").transform(Number).pipe(z.number().int().min(1).max(4)),
    tp_ret_issqn: texto.default("1").transform(Number).pipe(z.number().int().min(1).max(3)),
    aliquota_iss: texto
      .optional()
      .transform((v) => (v ? Number(v.replace(",", ".")) : null))
      .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 10), "Alíquota de ISS deve estar entre 0 e 9,99%."),
    favorito: marcado.optional().default(false),
    padrao: marcado.optional().default(false),
  })
  .transform((v) => ({ ...v, favorito: v.favorito || v.padrao }));
export type PerfilAtividadeEntrada = z.infer<typeof perfilAtividadeSchema>;

const textoOpcional = texto.optional().transform((v) => (v ? v : null));

/** Tomador da agenda de um cliente prestador. */
export const tomadorSchema = z.object({
  documento: texto
    .transform(somenteDigitos)
    .refine((d) => (d.length === 11 && cpfValido(d)) || (d.length === 14 && cnpjValido(d)), "CPF ou CNPJ do tomador inválido."),
  nome: texto.min(1, "Informe o nome do tomador."),
  inscricao_municipal: textoOpcional,
  email: textoOpcional.refine((v) => v === null || z.email().safeParse(v).success, "E-mail inválido."),
  cep: opcional(/^[0-9]{8}$/, "CEP deve ter 8 dígitos."),
  codigo_municipio_ibge: opcional(/^[0-9]{7}$/, "Código IBGE do município deve ter 7 dígitos."),
  logradouro: textoOpcional,
  numero: textoOpcional,
  complemento: textoOpcional,
  bairro: textoOpcional,
});
export type TomadorEntrada = z.infer<typeof tomadorSchema>;

/** Valor da nota digitado em reais → centavos (> 0). */
export const valorNotaSchema = texto
  .min(1, "Informe o valor da nota.")
  .transform(parseBRL)
  .pipe(z.number().int().positive("O valor da nota deve ser maior que zero."));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Confere o envio do formulário de nova nota: o id gerado na tela (evita criar a nota em dobro em
 * reenvios) e o ambiente que o usuário viu (evita emitir em produção achando que é homologação).
 */
export function conferirEnvioNota(
  f: { id_nota: string; ambiente_exibido: string },
  ambienteAtual: "homologacao" | "producao",
): { id: string } | { erro: string } {
  if (!UUID.test(f.id_nota)) return { erro: "Formulário desatualizado. Recarregue a página e tente de novo." };
  if (f.ambiente_exibido !== ambienteAtual) {
    return {
      erro: `O ambiente de emissão mudou para ${ambienteAtual === "producao" ? "PRODUÇÃO" : "HOMOLOGAÇÃO"} depois que esta tela foi aberta. Recarregue a página e confira antes de emitir.`,
    };
  }
  return { id: f.id_nota };
}

/** Data de competência da nota: data real (AAAA-MM-DD), não posterior a hoje (a Receita recusa competência futura). */
export const dataCompetenciaSchema = (hoje: string) =>
  texto
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data de competência.")
    .refine((v) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
      const [a, m, d] = v.split("-").map(Number);
      const t = new Date(Date.UTC(a, m - 1, d));
      return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v;
    }, "Data de competência inválida.")
    .refine((v) => v <= hoje, "A data de competência não pode ser futura.");
