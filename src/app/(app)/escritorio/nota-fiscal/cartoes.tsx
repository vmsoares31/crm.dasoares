"use client";

import { useActionState, useState } from "react";

import { Mensagem } from "@/components/mensagem";
import { CamposFiscais, type ValoresFiscais } from "@/components/nfse/campos-fiscais";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { alterarAmbiente, enviarCertificado, salvarParametrosFiscais, type Resultado } from "./actions";

export function CartaoParametros({ valores, somenteLeitura }: { valores: ValoresFiscais; somenteLeitura: boolean }) {
  const [estado, acao, pendente] = useActionState<Resultado, FormData>(salvarParametrosFiscais, {});
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Parâmetros fiscais do escritório</h2></CardTitle>
        <CardDescription>Usados em todas as notas emitidas pelo CNPJ do escritório.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={acao} className="space-y-4">
          <fieldset disabled={somenteLeitura} className="space-y-4">
            <CamposFiscais valores={valores} />
            {!somenteLeitura && <Button type="submit" disabled={pendente}>Salvar parâmetros</Button>}
          </fieldset>
          {estado.erro && <Mensagem tipo="erro">{estado.erro}</Mensagem>}
          {estado.ok && <Mensagem tipo="ok">Parâmetros salvos.</Mensagem>}
        </form>
      </CardContent>
    </Card>
  );
}

export function CartaoCertificado({
  titular,
  cnpj,
  validade,
  diasRestantes,
  somenteLeitura,
}: {
  titular: string | null;
  cnpj: string | null;
  validade: string | null;
  diasRestantes: number | null;
  somenteLeitura: boolean;
}) {
  const [estado, acao, pendente] = useActionState<Resultado, FormData>(enviarCertificado, {});
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Certificado digital A1</h2></CardTitle>
        <CardDescription>
          {titular ? `${titular} — CNPJ ${cnpj} — válido até ${validade}` : "Nenhum certificado cadastrado: não é possível emitir notas."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {diasRestantes !== null && diasRestantes <= 30 && (
          <p role="alert" className="rounded-lg bg-yellow-100 px-3 py-2 text-sm font-medium text-yellow-950">
            {diasRestantes < 0 ? "O certificado está vencido." : `O certificado vence em ${diasRestantes} dia(s). Providencie a renovação.`}
          </p>
        )}
        {!somenteLeitura && (
          <form action={acao} className="flex flex-wrap items-end gap-3">
            <label className="space-y-1.5 text-sm font-medium"><span>Arquivo (.pfx ou .p12)</span>
              <input type="file" name="certificado" accept=".pfx,.p12" required className="block text-sm font-normal text-muted-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:text-sm file:font-semibold file:text-accent-foreground" />
            </label>
            <label className="space-y-1.5 text-sm font-medium"><span>Senha</span>
              <input type="password" name="senha" required autoComplete="off" className="campo font-normal" />
            </label>
            <Button type="submit" disabled={pendente}>{titular ? "Substituir certificado" : "Enviar certificado"}</Button>
          </form>
        )}
        {estado.erro && <Mensagem tipo="erro">{estado.erro}</Mensagem>}
        {estado.ok && <Mensagem tipo="ok">Certificado guardado.</Mensagem>}
      </CardContent>
    </Card>
  );
}

export function CartaoAmbiente({ ambiente, somenteLeitura }: { ambiente: string; somenteLeitura: boolean }) {
  const [estado, acao, pendente] = useActionState<Resultado, FormData>(alterarAmbiente, {});
  const [confirmacao, setConfirmacao] = useState("");
  const destino = ambiente === "producao" ? "homologacao" : "producao";
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Ambiente de emissão</h2></CardTitle>
        <CardDescription>
          Atual: <strong>{ambiente === "producao" ? "Produção (notas com valor fiscal)" : "Homologação (testes, sem valor fiscal)"}</strong>
        </CardDescription>
      </CardHeader>
      {!somenteLeitura && (
        <CardContent>
          <form action={acao} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="ambiente" value={destino} />
            {destino === "producao" && (
              <label className="space-y-1.5 text-sm font-medium"><span>Digite PRODUÇÃO para confirmar</span>
                <input name="confirmacao" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} autoComplete="off" className="campo font-normal" />
              </label>
            )}
            <Button type="submit" variant={destino === "producao" ? "default" : "outline"} disabled={pendente || (destino === "producao" && confirmacao.trim() !== "PRODUÇÃO")}>
              {destino === "producao" ? "Passar a emitir em produção" : "Voltar para homologação"}
            </Button>
          </form>
          {estado.erro && <Mensagem tipo="erro" className="mt-3">{estado.erro}</Mensagem>}
          {estado.ok && <Mensagem tipo="ok" className="mt-3">Ambiente alterado.</Mensagem>}
        </CardContent>
      )}
    </Card>
  );
}
