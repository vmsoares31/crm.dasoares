import Link from "next/link";
import { Plus } from "lucide-react";

import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { FaixaAmbiente } from "@/components/faixa-ambiente";
import { Card } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { obterEscritorio } from "@/db/escritorio";
import { listarNotas } from "@/db/nfse-notas";
import { formatarBRL } from "@/domain/dinheiro";
import type { DadosNota } from "@/domain/nfse-nota";
import { pode } from "@/domain/permissoes";
import { usuarioAtual } from "@/lib/auth";
import { SeloNota } from "./selo-nota";

const SITUACOES = ["rascunho", "enviando", "autorizada", "rejeitada", "pendente_verificacao", "cancelada"];

export default async function NotasFiscaisPage({ searchParams }: { searchParams: Promise<{ situacao?: string; ambiente?: string }> }) {
  const f = await searchParams;
  const situacao = SITUACOES.includes(f.situacao ?? "") ? f.situacao : undefined;
  const ambiente = f.ambiente === "producao" || f.ambiente === "homologacao" ? f.ambiente : undefined;
  const [usuario, e, notas] = await Promise.all([usuarioAtual(), obterEscritorio(), listarNotas({ situacao, ambiente })]);
  const podeEmitir = !!usuario && pode(usuario.permissoes, "nfse.emitir");

  return (
    <div className="max-w-5xl space-y-6">
      <CabecalhoPagina
        titulo="Notas fiscais"
        descricao="NFS-e emitidas pelo escritório e em nome dos clientes."
        acoes={podeEmitir && <Link href="/notas-fiscais/nova" className={buttonVariants()}><Plus aria-hidden /> Nova nota</Link>}
      />
      <FaixaAmbiente ambiente={e.nfse_ambiente} />
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <label className="space-y-1.5 font-medium"><span>Situação</span>
          <select name="situacao" defaultValue={situacao ?? ""} className="campo font-normal">
            <option value="">Todas</option>
            {SITUACOES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
          </select></label>
        <label className="space-y-1.5 font-medium"><span>Ambiente</span>
          <select name="ambiente" defaultValue={ambiente ?? ""} className="campo font-normal">
            <option value="">Todos</option><option value="producao">Produção</option><option value="homologacao">Homologação</option>
          </select></label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>Filtrar</button>
      </form>
      <Card className="py-0">
        <div className="overflow-x-auto">
          <table className="tabela">
            <thead><tr><th>Criada em</th><th>Prestador</th><th>Tomador</th><th>Competência</th><th>Valor</th><th>Situação</th><th>Ambiente</th></tr></thead>
            <tbody>
              {notas.length === 0 && <tr><td colSpan={7} className="text-center text-muted-foreground">Nenhuma nota.</td></tr>}
              {notas.map((n) => {
                const d = n.dados as unknown as DadosNota;
                return (
                  <tr key={n.id}>
                    <td><Link href={`/notas-fiscais/${n.id}`} className="link">{new Date(n.criado_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</Link></td>
                    <td>{d.prestador.nome ?? d.prestador.cnpj}</td>
                    <td>{d.tomador.nome}</td>
                    <td>{n.competencia.split("-").reverse().join("/")}</td>
                    <td>{formatarBRL(n.valor_servico)}</td>
                    <td><SeloNota situacao={n.situacao} /></td>
                    <td>{n.ambiente === "producao" ? "Produção" : "Homologação"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
