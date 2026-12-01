// Assinatura XMLDSig enveloped (módulo puro).
import { SignedXml } from "xml-crypto";

import type { CertificadoA1 } from "./certificado";
import { ALGORITMO_ASSINATURA } from "./protocolo";

/**
 * Assina o elemento `infDPS` ou `infPedReg` (referência ao seu atributo Id) e coloca a
 * <Signature> como último filho do elemento raiz, irmã do elemento assinado.
 */
export function assinarXml(xml: string, elementoAssinado: "infDPS" | "infPedReg", cert: CertificadoA1): string {
  const sig = new SignedXml({
    privateKey: cert.chavePrivadaPem,
    publicCert: cert.certificadoPem,
    signatureAlgorithm: ALGORITMO_ASSINATURA.assinatura,
    canonicalizationAlgorithm: ALGORITMO_ASSINATURA.canonicalizacao,
  });
  sig.addReference({
    xpath: `//*[local-name()='${elementoAssinado}']`,
    digestAlgorithm: ALGORITMO_ASSINATURA.digest,
    transforms: [...ALGORITMO_ASSINATURA.transforms],
  });
  sig.computeSignature(xml, {
    location: { reference: `//*[local-name()='${elementoAssinado}']`, action: "after" },
  });
  return sig.getSignedXml();
}
