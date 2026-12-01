import "server-only";

import { carregarCertificado, validarCertificadoDoEscritorio, type CertificadoA1 } from "@/lib/nfse/certificado";
import { cifrar, decifrar } from "@/lib/nfse/cofre";
import { createServiceClient } from "@/lib/supabase/server";

const BUCKET = "nfse";

function chave(): string {
  const k = process.env.NFSE_CHAVE_CRIPTO;
  if (!k) throw new Error("NFSE_CHAVE_CRIPTO não configurada no servidor.");
  return k;
}

/** Valida o PFX contra o CNPJ do escritório, guarda cifrado no bucket privado e grava os metadados. */
export async function salvarCertificadoEscritorio(pfx: Buffer, senha: string): Promise<{ titular: string; validoAte: Date }> {
  const supabase = createServiceClient();
  const { data: esc, error } = await supabase.from("escritorio").select("id, cnpj, nfse_cert_path").limit(1).single();
  if (error || !esc) throw new Error("Cadastro do escritório não encontrado.");

  const cert = validarCertificadoDoEscritorio(pfx, senha, esc.cnpj);
  const caminho = `certificados/escritorio-${Date.now()}.pfx.enc`;
  const { error: erroUp } = await supabase.storage
    .from(BUCKET)
    .upload(caminho, Buffer.from(cifrar(pfx, chave()), "utf8"), { contentType: "text/plain", upsert: false });
  if (erroUp) throw new Error(`Falha ao guardar o certificado: ${erroUp.message}`);

  const { error: erroUpd } = await supabase
    .from("escritorio")
    .update({
      nfse_cert_path: caminho,
      nfse_cert_senha_cifrada: cifrar(Buffer.from(senha, "utf8"), chave()),
      nfse_cert_titular: cert.titular,
      nfse_cert_cnpj: cert.cnpj,
      nfse_cert_validade: cert.validoAte.toISOString(),
    })
    .eq("id", esc.id);
  if (erroUpd) {
    await supabase.storage.from(BUCKET).remove([caminho]);
    throw new Error(`Falha ao registrar o certificado: ${erroUpd.message}`);
  }
  if (esc.nfse_cert_path) await supabase.storage.from(BUCKET).remove([esc.nfse_cert_path]);
  return { titular: cert.titular, validoAte: cert.validoAte };
}

/** Certificado do escritório pronto para assinar e conectar (só no servidor). */
export async function obterCertificadoEscritorio(): Promise<CertificadoA1> {
  const supabase = createServiceClient();
  const { data: esc } = await supabase
    .from("escritorio")
    .select("nfse_cert_path, nfse_cert_senha_cifrada")
    .limit(1)
    .single();
  if (!esc?.nfse_cert_path || !esc.nfse_cert_senha_cifrada) {
    throw new Error("Certificado do escritório não cadastrado.");
  }
  const { data: arquivo, error } = await supabase.storage.from(BUCKET).download(esc.nfse_cert_path);
  if (error || !arquivo) throw new Error("Não foi possível ler o certificado guardado.");
  const pfx = decifrar(await arquivo.text(), chave());
  const senha = decifrar(esc.nfse_cert_senha_cifrada, chave()).toString("utf8");
  return carregarCertificado(pfx, senha);
}
