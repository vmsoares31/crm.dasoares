"use client";

import { useActionState, useTransition, useState } from "react";

import { Mensagem } from "@/components/mensagem";
import { Button } from "@/components/ui/button";
import { cancelar, emitir, marcarCanceladaPortal, type Resultado } from "../actions";

export function BotaoEmitir({ notaId, rotulo }: { notaId: string; rotulo: string }) {
  const [pendente, iniciar] = useTransition();
  const [r, setR] = useState<Resultado>({});
  return (
    <div className="space-y-2">
      <Button disabled={pendente} onClick={() => iniciar(async () => setR(await emitir(notaId)))}>
        {pendente ? "Enviando à Receita…" : rotulo}
      </Button>
      {r.erro && <Mensagem tipo="erro">{r.erro}</Mensagem>}
    </div>
  );
}

export function FormCancelamento({ notaId, viaPortal }: { notaId: string; viaPortal: boolean }) {
  const [estado, acao, pendente] = useActionState<Resultado, FormData>(
    (viaPortal ? marcarCanceladaPortal : cancelar).bind(null, notaId),
    {},
  );
  return (
    <details>
      <summary className="cursor-pointer text-sm font-semibold text-destructive">
        {viaPortal ? "Marcar como cancelada no portal" : "Cancelar nota"}
      </summary>
      <form action={acao} className="mt-3 space-y-3">
        {viaPortal && (
          <p className="text-sm text-muted-foreground">
            Notas de clientes não podem ser canceladas pelo CRM (a Receita não aceita cancelamento por procuração). Cancele no
            portal da NFS-e e registre aqui.
          </p>
        )}
        <label className="block space-y-1.5 text-sm font-medium"><span>Motivo (mínimo 15 caracteres)</span>
          <input name="motivo" required minLength={viaPortal ? 1 : 15} className="campo w-full font-normal" /></label>
        <Button type="submit" variant="destructive" disabled={pendente}>
          {viaPortal ? "Registrar cancelamento" : "Confirmar cancelamento na Receita"}
        </Button>
        {estado.erro && <Mensagem tipo="erro">{estado.erro}</Mensagem>}
        {estado.ok && <Mensagem tipo="ok">Cancelamento registrado.</Mensagem>}
      </form>
    </details>
  );
}
