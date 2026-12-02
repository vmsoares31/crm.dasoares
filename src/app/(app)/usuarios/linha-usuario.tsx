"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { SituacaoBadge } from "@/components/situacao-badge";
import type { Papel } from "@/domain/permissoes";
import { definirAtivo, gerarLinkSenha, mudarPapel } from "./actions";

type Props = { id: string; nome: string; papel: Papel; ativo: boolean };

export function LinhaUsuario({ id, nome, papel, ativo }: Props) {
  const [erro, setErro] = useState<string>();
  const [link, setLink] = useState<{ url: string; email?: string }>();
  const [copiado, setCopiado] = useState(false);
  const [pendente, iniciar] = useTransition();

  function executar(fn: () => Promise<{ erro?: string }>) {
    setErro(undefined);
    iniciar(async () => {
      const r = await fn();
      if (r.erro) setErro(r.erro);
    });
  }

  function gerarLink() {
    setErro(undefined);
    setLink(undefined);
    setCopiado(false);
    iniciar(async () => {
      const r = await gerarLinkSenha(id);
      if (r.erro || !r.link) {
        setErro(r.erro ?? "Não foi possível gerar o link.");
        return;
      }
      setLink({ url: r.link, email: r.email });
      try {
        await navigator.clipboard.writeText(r.link);
        setCopiado(true);
      } catch {
        /* sem permissão de área de transferência: o link fica visível para copiar à mão */
      }
    });
  }

  return (
    <tr>
      <td className="font-medium">{nome}</td>
      <td>
        <select
          value={papel}
          disabled={pendente}
          onChange={(e) => executar(() => mudarPapel(id, e.target.value as Papel))}
          className="campo campo-compacto"
        >
          <option value="colaborador">Colaborador</option>
          <option value="administrador">Administrador</option>
        </select>
      </td>
      <td><SituacaoBadge situacao={ativo ? "ativo" : "inativo"} /></td>
      <td>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={pendente} onClick={() => executar(() => definirAtivo(id, !ativo))}>
            {ativo ? "Desativar" : "Ativar"}
          </Button>
          <Button size="sm" variant="outline" disabled={pendente} onClick={gerarLink}>
            Gerar link de senha
          </Button>
        </div>
        {link && (
          <div className="mt-2 max-w-md space-y-1 text-xs">
            <p className="text-muted-foreground">
              {copiado ? "Link copiado." : "Copie o link abaixo."} Envie para {link.email ?? "a pessoa"} pelo WhatsApp. Vale por 1 hora e só uma vez.
            </p>
            <input
              readOnly
              value={link.url}
              onFocus={(e) => e.currentTarget.select()}
              className="campo campo-compacto w-full font-mono"
              aria-label="Link de definição de senha"
            />
          </div>
        )}
        {erro && <p role="alert" className="mt-1 text-xs text-destructive">{erro}</p>}
      </td>
    </tr>
  );
}
