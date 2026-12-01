// Fonte única dos valores do protocolo da NFS-e Nacional (confirmar na produção restrita; ver design §10).

export const ALGORITMO_ASSINATURA = {
  assinatura: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
  digest: "http://www.w3.org/2001/04/xmlenc#sha256",
  canonicalizacao: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
  transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"],
} as const;
