"use client";

import { useActionState, useMemo, useState } from "react";
import { Star } from "lucide-react";

import { Mensagem } from "@/components/mensagem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { criarNota, type Resultado } from "../actions";

export type PerfilOpcao = { id: string; nome: string; favorito: boolean; padrao: boolean; descricao: string; codigos: string };
export type PrestadorOpcao = {
  id: string; // "escritorio" ou id do cliente
  nome: string;
  bloqueio: string | null;
  perfis: PerfilOpcao[];
  tomadores: { id: string; rotulo: string }[];
};

export function FormularioNota({
  prestadores,
  clientesTomadores,
  competenciaPadrao,
  podeEmitir,
  motivoSemEmissao,
  ambiente,
}: {
  prestadores: PrestadorOpcao[];
  clientesTomadores: { id: string; rotulo: string }[];
  competenciaPadrao: string;
  podeEmitir: boolean;
  motivoSemEmissao: string | null;
  ambiente: string;
}) {
  // Id da nota gerado na tela: reenvios do mesmo formulário caem na mesma nota.
  const [idNota] = useState(() => crypto.randomUUID());
  const [estado, acao, pendente] = useActionState<Resultado, FormData>(criarNota, {});
  const [prestadorId, setPrestadorId] = useState(prestadores[0]?.id ?? "");
  const prestador = useMemo(() => prestadores.find((p) => p.id === prestadorId), [prestadores, prestadorId]);
  const padrao = prestador?.perfis.find((p) => p.padrao) ?? prestador?.perfis[0];
  const [perfilId, setPerfilId] = useState(padrao?.id ?? "");
  const perfil = prestador?.perfis.find((p) => p.id === perfilId);
  const [descricao, setDescricao] = useState(padrao?.descricao ?? "");
  const [tomador, setTomador] = useState("");
  const escritorio = prestadorId === "escritorio";
  const bloqueio = prestador?.bloqueio ?? null;

  function trocarPrestador(id: string) {
    setPrestadorId(id);
    const p = prestadores.find((x) => x.id === id);
    const pad = p?.perfis.find((x) => x.padrao) ?? p?.perfis[0];
    setPerfilId(pad?.id ?? "");
    setDescricao(pad?.descricao ?? "");
    setTomador("");
  }
  function trocarPerfil(id: string) {
    setPerfilId(id);
    setDescricao(prestador?.perfis.find((x) => x.id === id)?.descricao ?? "");
  }

  const campo = "campo w-full font-normal";
  const favoritos = prestador?.perfis.filter((p) => p.favorito) ?? [];
  const outros = prestador?.perfis.filter((p) => !p.favorito) ?? [];

  return (
    <form action={acao} className="space-y-6">
      <input type="hidden" name="id_nota" value={idNota} />
      <input type="hidden" name="ambiente_exibido" value={ambiente} />
      <Card>
        <CardHeader><CardTitle><h2>1. Prestador</h2></CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <select name="prestador" value={prestadorId} onChange={(e) => trocarPrestador(e.target.value)} className={campo}>
            {prestadores.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
          {bloqueio && <p role="alert" className="rounded-lg bg-yellow-100 px-3 py-2 text-sm font-medium text-yellow-950">{bloqueio}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle><h2>2. Atividade</h2></CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <input type="hidden" name="perfil" value={perfilId} />
          {prestador?.perfis.length === 0 && (
            <p className="text-sm text-muted-foreground">Este prestador não tem perfil de atividade. Cadastre um antes de emitir.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {favoritos.map((p) => (
              <Button key={p.id} type="button" variant={p.id === perfilId ? "default" : "outline"} onClick={() => trocarPerfil(p.id)}>
                <Star aria-hidden className="size-4" /> {p.nome}
              </Button>
            ))}
          </div>
          {outros.length > 0 && (
            <select value={favoritos.some((f) => f.id === perfilId) ? "" : perfilId} onChange={(e) => e.target.value && trocarPerfil(e.target.value)} className={campo}>
              <option value="">Outros perfis…</option>
              {outros.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          )}
          {perfil && <p className="text-sm text-muted-foreground">{perfil.codigos}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle><h2>3. Tomador</h2></CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {escritorio ? (
            <select name="tomador" value={tomador} onChange={(e) => setTomador(e.target.value)} className={campo} required>
              <option value="">Selecione o cliente…</option>
              {clientesTomadores.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
            </select>
          ) : (
            <>
              <select name="tomador" value={tomador} onChange={(e) => setTomador(e.target.value)} className={campo} required>
                <option value="">Selecione o tomador…</option>
                {prestador?.tomadores.map((t) => <option key={t.id} value={t.id}>{t.rotulo}</option>)}
                <option value="novo">+ Novo tomador</option>
              </select>
              {tomador === "novo" && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <input name="novo_documento" placeholder="CPF ou CNPJ" className={campo} required />
                  <input name="novo_nome" placeholder="Nome / razão social" className={campo} required />
                  <input name="novo_email" type="email" placeholder="E-mail (opcional)" className={campo} />
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle><h2>4. Serviço e valor</h2></CardTitle></CardHeader>
        <CardContent className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium"><span>Data de competência</span>
            <input type="date" name="competencia" defaultValue={competenciaPadrao} max={competenciaPadrao} className={campo} required /></label>
          <label className="space-y-1.5 text-sm font-medium"><span>Valor do serviço (R$)</span>
            <input name="valor" inputMode="decimal" placeholder="0,00" className={campo} required /></label>
          <label className="space-y-1.5 text-sm font-medium sm:col-span-2"><span>Descrição do serviço</span>
            <textarea name="descricao" value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} className={campo} required /></label>
        </CardContent>
      </Card>

      {motivoSemEmissao && <p role="alert" className="rounded-lg bg-yellow-100 px-3 py-2 text-sm font-medium text-yellow-950">{motivoSemEmissao}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" name="acao" value="emitir" disabled={pendente || !podeEmitir || !!bloqueio || !perfilId}>{ambiente === "producao" ? "Emitir nota (PRODUÇÃO)" : "Emitir nota (homologação)"}</Button>
        <Button type="submit" name="acao" value="rascunho" variant="outline" disabled={pendente || !perfilId}>Salvar rascunho</Button>
      </div>
      {estado.erro && <Mensagem tipo="erro">{estado.erro}</Mensagem>}
    </form>
  );
}
