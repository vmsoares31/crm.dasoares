"use client";

import { useActionState } from "react";

import { salvarFiscalCliente, salvarTomador, type Resultado } from "@/app/(app)/nfse/actions";
import { Mensagem } from "@/components/mensagem";
import { CamposFiscais, type ValoresFiscais } from "@/components/nfse/campos-fiscais";
import { Button } from "@/components/ui/button";
import type { Tables } from "@/db/database.types";
import { formatarDocumento } from "@/domain/documentos";

export function FiscalCliente({
  clienteId,
  habilitado,
  valores,
  bloqueio,
  podeEditar,
}: {
  clienteId: string;
  habilitado: boolean;
  valores: ValoresFiscais;
  bloqueio: string | null;
  podeEditar: boolean;
}) {
  const [estado, acao, pendente] = useActionState<Resultado, FormData>(salvarFiscalCliente.bind(null, clienteId), {});
  return (
    <form action={acao} className="space-y-4">
      <fieldset disabled={!podeEditar} className="space-y-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="nfse_habilitado" defaultChecked={habilitado} /> Emitir notas em nome deste cliente (procuração)
        </label>
        <CamposFiscais valores={valores} />
        {bloqueio && <p role="alert" className="rounded-lg bg-yellow-100 px-3 py-2 text-sm font-medium text-yellow-950">{bloqueio}</p>}
        {podeEditar && <Button type="submit" disabled={pendente}>Salvar dados fiscais</Button>}
      </fieldset>
      {estado.erro && <Mensagem tipo="erro">{estado.erro}</Mensagem>}
      {estado.ok && <Mensagem tipo="ok">Dados fiscais salvos.</Mensagem>}
    </form>
  );
}

export function TomadoresCliente({ clienteId, tomadores, podeEditar }: { clienteId: string; tomadores: Tables<"nfse_tomadores">[]; podeEditar: boolean }) {
  const [estado, acao, pendente] = useActionState<Resultado, FormData>(salvarTomador.bind(null, clienteId), {});
  const campo = "campo w-full font-normal";
  return (
    <div className="space-y-3">
      {tomadores.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum tomador na agenda deste cliente.</p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm">
          {tomadores.map((t) => (
            <li key={t.id} className="flex flex-wrap gap-x-3 px-4 py-2">
              <strong>{t.nome}</strong>
              <span className="text-muted-foreground">{formatarDocumento(t.documento)}{t.email ? ` · ${t.email}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
      {podeEditar && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-primary">+ Novo tomador (ou atualizar pelo CPF/CNPJ)</summary>
          <form action={acao} className="mt-3 grid gap-x-4 gap-y-3 rounded-lg border p-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium"><span>CPF ou CNPJ</span><input name="documento" className={campo} required /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>Nome / razão social</span><input name="nome" className={campo} required /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>E-mail</span><input name="email" type="email" className={campo} /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>Inscrição municipal</span><input name="inscricao_municipal" className={campo} /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>CEP</span><input name="cep" className={campo} /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>Código IBGE do município</span><input name="codigo_municipio_ibge" className={campo} /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>Logradouro</span><input name="logradouro" className={campo} /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>Número</span><input name="numero" className={campo} /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>Complemento</span><input name="complemento" className={campo} /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>Bairro</span><input name="bairro" className={campo} /></label>
            <div className="sm:col-span-2"><Button type="submit" disabled={pendente}>Salvar tomador</Button></div>
            {estado.erro && <Mensagem tipo="erro" className="sm:col-span-2">{estado.erro}</Mensagem>}
            {estado.ok && <Mensagem tipo="ok" className="sm:col-span-2">Tomador salvo.</Mensagem>}
          </form>
        </details>
      )}
    </div>
  );
}
