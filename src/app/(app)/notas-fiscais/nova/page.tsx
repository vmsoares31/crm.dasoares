import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import { FaixaAmbiente } from "@/components/faixa-ambiente";
import { obterEscritorio } from "@/db/escritorio";
import { buscarTodas } from "@/db/paginar";
import type { PerfilAtividade } from "@/db/perfis-atividade";
import { formatarDocumento } from "@/domain/documentos";
import { bloqueioEmissao, type Regime } from "@/domain/nfse-fiscal";
import { exigirPermissaoPagina } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase/server";
import { FormularioNota, type PerfilOpcao, type PrestadorOpcao } from "./formulario-nota";

export const runtime = "nodejs";

function opcaoPerfil(p: PerfilAtividade): PerfilOpcao {
  return {
    id: p.id, nome: p.nome, favorito: p.favorito, padrao: p.padrao, descricao: p.descricao_padrao,
    codigos: [`Trib. nacional ${p.c_trib_nac}`, p.c_trib_mun && `compl. ${p.c_trib_mun}`, p.c_nbs && `NBS ${p.c_nbs}`, p.tp_ret_issqn !== 1 && "ISS retido"]
      .filter(Boolean)
      .join(" · "),
  };
}

function mesAnterior(): string {
  const [a, m] = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }).slice(0, 7).split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

export default async function NovaNotaPage() {
  await exigirPermissaoPagina("nfse.emitir");
  const supabase = await createServerClient();
  const e = await obterEscritorio();

  const [{ data: perfis }, { data: habilitados }, { data: tomadores }, clientes] = await Promise.all([
    supabase.from("perfis_atividade").select("*").eq("ativo", true).order("padrao", { ascending: false }).order("favorito", { ascending: false }).order("nome"),
    supabase.from("clientes").select("id, razao_social, documento, regime, codigo_municipio_ibge").eq("nfse_habilitado", true).order("razao_social"),
    supabase.from("nfse_tomadores").select("id, cliente_id, nome, documento").order("nome"),
    buscarTodas<{ id: string; razao_social: string; documento: string | null }>(
      (de, ate) => supabase.from("clientes").select("id, razao_social, documento").not("documento", "is", null).order("razao_social").order("id").range(de, ate) as never,
    ),
  ]);

  const perfisDe = (clienteId: string | null) => (perfis ?? []).filter((p) => p.cliente_id === clienteId).map(opcaoPerfil);
  const prestadores: PrestadorOpcao[] = [
    {
      id: "escritorio",
      nome: `${e.razao_social} (escritório)`,
      bloqueio: bloqueioEmissao({ regime: e.regime as Regime | null, codigoMunicipio: e.codigo_municipio_ibge }),
      perfis: perfisDe(null),
      tomadores: [],
    },
    ...(habilitados ?? []).map((c) => ({
      id: c.id,
      nome: `${c.razao_social}${c.documento ? ` (${formatarDocumento(c.documento)})` : ""}`,
      bloqueio: bloqueioEmissao({ regime: c.regime as Regime | null, codigoMunicipio: c.codigo_municipio_ibge }),
      perfis: perfisDe(c.id),
      tomadores: (tomadores ?? []).filter((t) => t.cliente_id === c.id).map((t) => ({ id: t.id, rotulo: `${t.nome} (${formatarDocumento(t.documento)})` })),
    })),
  ];

  const validade = e.nfse_cert_validade ? new Date(e.nfse_cert_validade) : null;
  const motivoSemEmissao = !e.nfse_cert_path
    ? "Cadastre o certificado digital do escritório em Escritório > Nota fiscal antes de emitir."
    : e.nfse_cert_cnpj && e.nfse_cert_cnpj !== e.cnpj
      ? "O certificado guardado é de outro CNPJ que o do escritório. Envie o certificado correto antes de emitir."
      : validade && validade.getTime() < Date.now()
      ? "O certificado digital do escritório está vencido. Envie o certificado renovado antes de emitir."
      : null;

  return (
    <div className="max-w-3xl space-y-6">
      <CabecalhoPagina titulo="Nova nota fiscal" voltar={{ href: "/notas-fiscais", rotulo: "Notas fiscais" }} />
      <FaixaAmbiente ambiente={e.nfse_ambiente} />
      <FormularioNota
        prestadores={prestadores}
        clientesTomadores={clientes.map((c) => ({ id: c.id, rotulo: `${c.razao_social} (${formatarDocumento(c.documento ?? "")})` }))}
        competenciaPadrao={mesAnterior()}
        podeEmitir={!motivoSemEmissao}
        motivoSemEmissao={motivoSemEmissao}
        ambiente={e.nfse_ambiente}
      />
    </div>
  );
}
