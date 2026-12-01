"use client";

import { useState } from "react";

import { aliquotaNominalSimples, type AnexoSimples, type FaixaSimples } from "@/domain/nfse-fiscal";

export type ValoresFiscais = {
  regime: string | null;
  codigo_municipio_ibge: string | null;
  inscricao_municipal: string | null;
  serie_dps: string;
  simples_anexo: string | null;
  simples_faixa: number | null;
  reg_ap_trib_sn: number;
};

const REGIMES: [string, string][] = [
  ["simples_nacional", "Simples Nacional (ME/EPP)"],
  ["mei", "MEI"],
  ["lucro_presumido", "Lucro Presumido"],
  ["lucro_real", "Lucro Real"],
];

/** Campos fiscais do prestador (regime, Anexo/faixa do Simples, município, IM, série). */
export function CamposFiscais({ valores }: { valores: ValoresFiscais }) {
  const [regime, setRegime] = useState(valores.regime ?? "");
  const [anexo, setAnexo] = useState(valores.simples_anexo ?? "");
  const [faixa, setFaixa] = useState(valores.simples_faixa ? String(valores.simples_faixa) : "");
  const nominal =
    regime === "simples_nacional" && anexo && faixa
      ? aliquotaNominalSimples(anexo as AnexoSimples, Number(faixa) as FaixaSimples)
      : null;

  return (
    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      <label className="space-y-1.5 text-sm font-medium">
        <span>Regime tributário</span>
        <select name="regime" value={regime} onChange={(e) => setRegime(e.target.value)} className="campo w-full font-normal" required>
          <option value="">Selecione…</option>
          {REGIMES.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
        </select>
      </label>
      <label className="space-y-1.5 text-sm font-medium">
        <span>Código IBGE do município</span>
        <input name="codigo_municipio_ibge" defaultValue={valores.codigo_municipio_ibge ?? "3550308"} inputMode="numeric" className="campo w-full font-normal" />
      </label>
      {regime === "simples_nacional" && (
        <>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Anexo do Simples</span>
            <select name="simples_anexo" value={anexo} onChange={(e) => setAnexo(e.target.value)} className="campo w-full font-normal">
              <option value="">Selecione…</option>
              {["I", "II", "III", "IV", "V"].map((a) => <option key={a} value={a}>Anexo {a}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Faixa de faturamento</span>
            <select name="simples_faixa" value={faixa} onChange={(e) => setFaixa(e.target.value)} className="campo w-full font-normal">
              <option value="">Selecione…</option>
              {[1, 2, 3, 4, 5, 6].map((f) => <option key={f} value={f}>{f}ª faixa</option>)}
            </select>
          </label>
          <p className="text-sm text-muted-foreground sm:col-span-2">
            Alíquota nominal informada na nota (tributos aproximados):{" "}
            <strong className="text-foreground">{nominal === null ? "—" : `${String(nominal).replace(".", ",")}%`}</strong>
          </p>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Regime de apuração no Simples</span>
            <select name="reg_ap_trib_sn" defaultValue={String(valores.reg_ap_trib_sn)} className="campo w-full font-normal">
              <option value="1">Tributos federais e municipal pelo Simples</option>
              <option value="2">Federais pelo Simples; ISS fora (sublimite)</option>
              <option value="3">Federais e municipal fora do Simples</option>
            </select>
          </label>
        </>
      )}
      <label className="space-y-1.5 text-sm font-medium">
        <span>Inscrição municipal</span>
        <input name="inscricao_municipal" defaultValue={valores.inscricao_municipal ?? ""} className="campo w-full font-normal" />
      </label>
      <label className="space-y-1.5 text-sm font-medium">
        <span>Série da DPS</span>
        <input name="serie_dps" defaultValue={valores.serie_dps} inputMode="numeric" className="campo w-full font-normal" />
      </label>
    </div>
  );
}
