// Leitura do certificado digital A1 (PFX/PKCS#12). Módulo puro: usado pelo servidor e pelos scripts.
import tls from "node:tls";

import forge from "node-forge";

export type CertificadoA1 = {
  chavePrivadaPem: string;
  certificadoPem: string;
  /** Certificado do titular seguido dos intermediários, em PEM. */
  cadeiaPem: string;
  /** CNPJ do CN no padrão ICP-Brasil "NOME:CNPJ"; null se ausente. */
  cnpj: string | null;
  titular: string;
  validoAte: Date;
  pfx: Buffer;
  senha: string;
};

export type MotivoCertificadoInvalido = "senha" | "formato" | "vencido";

export class CertificadoInvalidoError extends Error {
  constructor(
    public readonly motivo: MotivoCertificadoInvalido,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "CertificadoInvalidoError";
  }
}

function dataBR(d: Date): string {
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

/**
 * Opções de TLS mútuo a partir do que o node-forge decodificou. Não usa o PFX direto porque o
 * OpenSSL 3 do Node recusa PFX com criptografia legada (RC2-40), comum em A1 antigos.
 */
export function opcoesTls(cert: CertificadoA1): { key: string; cert: string } {
  return { key: cert.chavePrivadaPem, cert: cert.cadeiaPem };
}

/** Como carregarCertificado, mas exige que o certificado seja do CNPJ do escritório. */
export function validarCertificadoDoEscritorio(pfx: Buffer, senha: string, cnpjEscritorio: string, agora?: Date): CertificadoA1 {
  const cert = carregarCertificado(pfx, senha, agora);
  const esperado = cnpjEscritorio.replace(/\D/g, "");
  if (cert.cnpj !== esperado) {
    throw new CertificadoInvalidoError(
      "formato",
      `O certificado é do CNPJ ${cert.cnpj ?? "não identificado"}, mas o escritório é ${esperado}.`,
    );
  }
  return cert;
}

/** Abre o PFX e valida senha, formato e validade. Não compara o CNPJ com nenhum prestador (procuração). */
export function carregarCertificado(pfx: Buffer, senha: string, agora: Date = new Date()): CertificadoA1 {
  let asn1: forge.asn1.Asn1;
  try {
    asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary")));
  } catch {
    throw new CertificadoInvalidoError("formato", "O arquivo não é um certificado A1 (.pfx) válido.");
  }

  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, senha);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/password|MAC/i.test(msg)) {
      throw new CertificadoInvalidoError("senha", "Senha do certificado incorreta.");
    }
    throw new CertificadoInvalidoError("formato", "O arquivo não é um certificado A1 (.pfx) válido.");
  }

  const bolsaChave =
    p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ??
    p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag];
  const chave = bolsaChave?.[0]?.key;
  const certificados = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  // O certificado do titular é o que não é emissor de nenhum outro (folha da cadeia).
  const certs = certificados.map((b) => b.cert).filter((c): c is forge.pki.Certificate => !!c);
  const cert =
    certs.find((c) => !certs.some((o) => o !== c && o.issuer.hash === c.subject.hash)) ?? certs[0];
  if (!chave || !cert) {
    throw new CertificadoInvalidoError("formato", "O certificado não contém chave privada e certificado.");
  }

  const validoAte = cert.validity.notAfter;
  if (validoAte.getTime() < agora.getTime()) {
    throw new CertificadoInvalidoError("vencido", `Certificado vencido em ${dataBR(validoAte)}.`);
  }

  const cn = String(cert.subject.getField("CN")?.value ?? "");
  const m = /^(.*):(\d{14})$/.exec(cn);
  const certificadoPem = forge.pki.certificateToPem(cert);
  const chavePrivadaPem = forge.pki.privateKeyToPem(chave);
  const cadeiaPem = [certificadoPem, ...certs.filter((c) => c !== cert).map((c) => forge.pki.certificateToPem(c))].join("");

  // Garante que o Node consegue usar a chave/cadeia numa conexão TLS (erro claro antes de qualquer chamada).
  try {
    tls.createSecureContext({ key: chavePrivadaPem, cert: cadeiaPem });
  } catch {
    throw new CertificadoInvalidoError("formato", "O certificado não pode ser usado para conexão segura com a Receita.");
  }

  return {
    chavePrivadaPem,
    certificadoPem,
    cadeiaPem,
    cnpj: m ? m[2] : null,
    titular: m ? m[1] : cn,
    validoAte,
    pfx,
    senha,
  };
}
