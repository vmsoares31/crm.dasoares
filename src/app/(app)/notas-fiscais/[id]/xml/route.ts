import { obterNota } from "@/db/nfse-notas";
import { usuarioAtual } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const usuario = await usuarioAtual();
  if (!usuario) return new Response("Não autorizado", { status: 401 });
  const { id } = await params;
  const n = await obterNota(id);
  if (!n?.nfse_xml) return new Response("XML não disponível", { status: 404 });
  const nome = `NFSe-${n.chave_acesso ?? n.id}.xml`;
  return new Response(n.nfse_xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${nome}"` },
  });
}
