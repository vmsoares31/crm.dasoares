import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { FaixaAmbiente } from "@/components/faixa-ambiente";
import { obterEscritorio } from "@/db/escritorio";
import { listarPerfis } from "@/db/perfis-atividade";
import { PerfisAtividade } from "@/components/nfse/perfis-atividade";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatarDocumento } from "@/domain/documentos";
import { pode } from "@/domain/permissoes";
import { usuarioAtual } from "@/lib/auth";
import { CartaoAmbiente, CartaoCertificado, CartaoParametros } from "./cartoes";

export const runtime = "nodejs";

const DIA = 24 * 3600 * 1000;

export default async function NotaFiscalEscritorioPage() {
  const usuario = await usuarioAtual();
  const somenteLeitura = !usuario || !pode(usuario.permissoes, "nfse.configurar");
  const [e, perfis] = await Promise.all([obterEscritorio(), listarPerfis(null)]);
  const validade = e.nfse_cert_validade ? new Date(e.nfse_cert_validade) : null;

  return (
    <div className="max-w-4xl space-y-6">
      <CabecalhoPagina
        titulo="Nota fiscal do escritório"
        voltar={{ href: "/escritorio", rotulo: "Escritório" }}
        descricao={somenteLeitura ? "Somente leitura: apenas administradores podem alterar." : "Parâmetros, certificado e ambiente da NFS-e nacional."}
      />
      <FaixaAmbiente ambiente={e.nfse_ambiente} />
      <CartaoParametros
        somenteLeitura={somenteLeitura}
        valores={{
          regime: e.regime,
          codigo_municipio_ibge: e.codigo_municipio_ibge,
          inscricao_municipal: e.inscricao_municipal,
          serie_dps: e.serie_dps,
          simples_anexo: e.simples_anexo,
          simples_faixa: e.simples_faixa,
          reg_ap_trib_sn: e.reg_ap_trib_sn,
        }}
      />
      <CartaoCertificado
        somenteLeitura={somenteLeitura}
        titular={e.nfse_cert_titular}
        cnpj={e.nfse_cert_cnpj ? formatarDocumento(e.nfse_cert_cnpj) : null}
        validade={validade ? validade.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null}
        diasRestantes={validade ? Math.floor((validade.getTime() - Date.now()) / DIA) : null}
      />
      <Card>
        <CardHeader>
          <CardTitle><h2>Perfis de atividade do escritório</h2></CardTitle>
          <CardDescription>Códigos fiscais padrão das notas do escritório. O perfil padrão vem selecionado.</CardDescription>
        </CardHeader>
        <CardContent><PerfisAtividade clienteId={null} perfis={perfis} podeEditar={!somenteLeitura} /></CardContent>
      </Card>
      <CartaoAmbiente ambiente={e.nfse_ambiente} somenteLeitura={somenteLeitura} />
    </div>
  );
}
