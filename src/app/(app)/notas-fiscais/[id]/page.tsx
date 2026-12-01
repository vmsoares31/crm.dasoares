import { notFound } from "next/navigation";

import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { FaixaAmbiente } from "@/components/faixa-ambiente";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { obterNota } from "@/db/nfse-notas";
import { formatarBRL } from "@/domain/dinheiro";
import { resumoNota, type DadosNota } from "@/domain/nfse-nota";
import { pode } from "@/domain/permissoes";
import { usuarioAtual } from "@/lib/auth";
import { SeloNota } from "../selo-nota";
import { BotaoEmitir, FormCancelamento } from "./acoes-nota";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Erro = { codigo?: string; descricao?: string };

export default async function NotaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aviso?: string }>;
}) {
  const { id } = await params;
  const { aviso } = await searchParams;
  if (!UUID.test(id)) notFound();
  const [n, usuario] = await Promise.all([obterNota(id), usuarioAtual()]);
  if (!n) notFound();
  const d = n.dados as unknown as DadosNota;
  const r = resumoNota(d);
  const podeEmitir = !!usuario && pode(usuario.permissoes, "nfse.emitir");
  const podeCancelar = !!usuario && pode(usuario.permissoes, "nfse.cancelar");
  const doCliente = d.prestador.tipo === "cliente";
  const erros: Erro[] = Array.isArray(n.erros) ? (n.erros as Erro[]) : [];

  const linhas: [string, React.ReactNode][] = [
    ["Situação", <SeloNota key="s" situacao={n.situacao} />],
    ["Prestador", r.prestador],
    ["Tomador", r.tomador],
    ["Atividade", `${d.perfil.nome ?? ""} — ${r.codigos}`],
    ["Data de competência", d.competencia.split("-").reverse().join("/")],
    ["Valor do serviço", formatarBRL(n.valor_servico)],
    ["Descrição", d.descricao],
    ["Número da DPS", n.n_dps ? `${n.serie}/${n.n_dps}` : "—"],
    ["Chave de acesso", n.chave_acesso ?? "—"],
    ["Autorizada em", n.autorizada_em ? new Date(n.autorizada_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—"],
  ];
  if (n.situacao === "cancelada") {
    linhas.push(["Cancelamento", `${n.cancelamento_via === "portal" ? "No portal" : "Pelo CRM"} — ${n.cancelamento_motivo ?? ""}`]);
  }

  return (
    <div className="max-w-3xl space-y-6">
      <CabecalhoPagina titulo="Nota fiscal" voltar={{ href: "/notas-fiscais", rotulo: "Notas fiscais" }} />
      <FaixaAmbiente ambiente={n.ambiente} />
      {aviso && n.situacao === "rascunho" && (
        <p role="alert" className="rounded-lg bg-yellow-100 px-3 py-2 text-sm font-medium text-yellow-950">A nota foi salva como rascunho, mas não foi emitida: {aviso}</p>
      )}
      <Card>
        <CardHeader><CardTitle><h2>Dados da nota</h2></CardTitle></CardHeader>
        <CardContent>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
            {linhas.map(([k, v]) => (
              <div key={k} className="contents"><dt className="font-medium text-muted-foreground">{k}</dt><dd className="break-all">{v}</dd></div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {erros.length > 0 && n.situacao !== "autorizada" && (
        <Card>
          <CardHeader><CardTitle><h2>Retorno da Receita</h2></CardTitle></CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
              {erros.map((e, i) => <li key={i}>{e.codigo ? `${e.codigo} — ` : ""}{e.descricao}</li>)}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle><h2>Ações</h2></CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {podeEmitir && n.situacao === "rascunho" && <BotaoEmitir notaId={n.id} rotulo="Emitir nota" />}
          {podeEmitir && n.situacao === "rejeitada" && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                A nota usa os dados do momento em que foi criada. Se o erro for de cadastro (códigos, tomador, regime), corrija o
                cadastro e crie uma nova nota; se foi uma falha momentânea, tente de novo.
              </p>
              <BotaoEmitir notaId={n.id} rotulo="Tentar de novo" />
            </div>
          )}
          {podeEmitir && (n.situacao === "pendente_verificacao" || (n.situacao === "enviando" && Date.now() - Date.parse(n.atualizado_em) > 3 * 60_000)) && (
            <BotaoEmitir notaId={n.id} rotulo="Verificar na Receita e reenviar" />
          )}
          {n.nfse_xml && <a href={`/notas-fiscais/${n.id}/xml`} className="link block text-sm">Baixar XML da NFS-e</a>}
          {n.situacao === "autorizada" && (doCliente ? podeEmitir : podeCancelar) && <FormCancelamento notaId={n.id} viaPortal={doCliente} />}
        </CardContent>
      </Card>
    </div>
  );
}
