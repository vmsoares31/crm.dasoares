// Leitura do certificado digital A1 (PFX/PKCS#12). Módulo puro: usado pelo servidor e pelos scripts.
import forge from "node-forge";

export type CertificadoA1 = {
  chavePrivadaPem: string;
  certificadoPem: string;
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

  return {
    chavePrivadaPem: forge.pki.privateKeyToPem(chave),
    certificadoPem: forge.pki.certificateToPem(cert),
    cnpj: m ? m[2] : null,
    titular: m ? m[1] : cn,
    validoAte,
    pfx,
    senha,
  };
}
