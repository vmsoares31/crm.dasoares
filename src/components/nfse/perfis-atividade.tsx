"use client";

import { useActionState, useTransition } from "react";
import { Star } from "lucide-react";

import { arquivarPerfil, salvarPerfil, type Resultado } from "@/app/(app)/nfse/actions";
import { Mensagem } from "@/components/mensagem";
import { Button } from "@/components/ui/button";
import type { Tables } from "@/db/database.types";

type Perfil = Tables<"perfis_atividade">;

const TRIB: [number, string][] = [[1, "Operação tributável"], [2, "Imunidade"], [3, "Exportação de serviço"], [4, "Não incidência"]];
const RET: [number, string][] = [[1, "ISS não retido"], [2, "Retido pelo tomador"], [3, "Retido pelo intermediário"]];

function FormularioPerfil({ clienteId, perfil, aoSalvar }: { clienteId: string | null; perfil?: Perfil; aoSalvar?: string }) {
  const [estado, acao, pendente] = useActionState<Resultado, FormData>(salvarPerfil.bind(null, clienteId, perfil?.id ?? null), {});
  const campo = "campo w-full font-normal";
  return (
    <form action={acao} className="grid gap-x-4 gap-y-3 rounded-lg border p-4 sm:grid-cols-2">
      <label className="space-y-1.5 text-sm font-medium sm:col-span-2"><span>Nome do perfil</span>
        <input name="nome" defaultValue={perfil?.nome ?? ""} placeholder="Ex.: Serviços contábeis" className={campo} required /></label>
      <label className="space-y-1.5 text-sm font-medium"><span>Código de tributação nacional (6 dígitos)</span>
        <input name="c_trib_nac" defaultValue={perfil?.c_trib_nac ?? ""} inputMode="numeric" className={campo} required /></label>
      <label className="space-y-1.5 text-sm font-medium"><span>Código complementar municipal (3 dígitos)</span>
        <input name="c_trib_mun" defaultValue={perfil?.c_trib_mun ?? ""} inputMode="numeric" className={campo} /></label>
      <label className="space-y-1.5 text-sm font-medium"><span>Item NBS (9 dígitos)</span>
        <input name="c_nbs" defaultValue={perfil?.c_nbs ?? ""} inputMode="numeric" className={campo} /></label>
      <label className="space-y-1.5 text-sm font-medium"><span>Alíquota do ISS (%) — opcional</span>
        <input name="aliquota_iss" defaultValue={perfil?.aliquota_iss != null ? String(perfil.aliquota_iss).replace(".", ",") : ""} className={campo} /></label>
      <label className="space-y-1.5 text-sm font-medium"><span>Tributação do ISS</span>
        <select name="trib_issqn" defaultValue={String(perfil?.trib_issqn ?? 1)} className={campo}>
          {TRIB.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
        </select></label>
      <label className="space-y-1.5 text-sm font-medium"><span>Retenção do ISS</span>
        <select name="tp_ret_issqn" defaultValue={String(perfil?.tp_ret_issqn ?? 1)} className={campo}>
          {RET.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
        </select></label>
      <label className="space-y-1.5 text-sm font-medium sm:col-span-2"><span>Descrição padrão do serviço</span>
        <textarea name="descricao_padrao" defaultValue={perfil?.descricao_padrao ?? ""} rows={2} className={campo} required /></label>
      <div className="flex flex-wrap items-center gap-4 text-sm sm:col-span-2">
        <label className="flex items-center gap-2"><input type="checkbox" name="favorito" defaultChecked={perfil?.favorito ?? false} /> Favorito</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="padrao" defaultChecked={perfil?.padrao ?? false} /> Padrão (vem selecionado na nota)</label>
        <Button type="submit" disabled={pendente} className="ml-auto">{aoSalvar ?? "Salvar perfil"}</Button>
      </div>
      {estado.erro && <Mensagem tipo="erro" className="sm:col-span-2">{estado.erro}</Mensagem>}
      {estado.ok && <Mensagem tipo="ok" className="sm:col-span-2">Perfil salvo.</Mensagem>}
    </form>
  );
}

/** Lista de perfis de atividade com favoritos, padrão, edição e arquivamento. */
export function PerfisAtividade({ clienteId, perfis, podeEditar }: { clienteId: string | null; perfis: Perfil[]; podeEditar: boolean }) {
  const [arquivando, iniciar] = useTransition();
  return (
    <div className="space-y-3">
      {perfis.length === 0 && <p className="text-sm text-muted-foreground">Nenhum perfil de atividade cadastrado.</p>}
      <ul className="space-y-2">
        {perfis.map((p) => (
          <li key={p.id} className="rounded-lg border">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                {p.favorito ? <Star aria-label="Favorito" className="size-4 fill-yellow-400 text-yellow-500" /> : <span className="size-4" />}
                <strong>{p.nome}</strong>
                {p.padrao && <span className="rounded bg-accent px-1.5 py-0.5 text-xs font-semibold">Padrão</span>}
                <span className="text-muted-foreground">
                  cTribNac {p.c_trib_nac}{p.c_trib_mun ? ` · compl. ${p.c_trib_mun}` : ""}{p.c_nbs ? ` · NBS ${p.c_nbs}` : ""}
                  {p.tp_ret_issqn !== 1 ? " · ISS retido" : ""}
                </span>
              </summary>
              {podeEditar && (
                <div className="space-y-3 px-4 pb-4">
                  <FormularioPerfil clienteId={clienteId} perfil={p} />
                  <Button variant="outline" size="sm" disabled={arquivando} onClick={() => iniciar(async () => { await arquivarPerfil(clienteId, p.id); })}>
                    Arquivar perfil
                  </Button>
                </div>
              )}
            </details>
          </li>
        ))}
      </ul>
      {podeEditar && (
        <details className="rounded-lg">
          <summary className="cursor-pointer text-sm font-semibold text-primary">+ Novo perfil de atividade</summary>
          <div className="mt-3"><FormularioPerfil clienteId={clienteId} aoSalvar="Criar perfil" /></div>
        </details>
      )}
    </div>
  );
}
