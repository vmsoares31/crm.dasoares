import forge from "node-forge";

/** Gera um PFX autoassinado para testes (chave RSA 2048 gerada uma vez por processo). */
let chaves: forge.pki.rsa.KeyPair | undefined;

export function gerarPfxTeste(opts: { senha?: string; validoAte?: Date; cn?: string } = {}): Buffer {
  const senha = opts.senha ?? "1234";
  chaves ??= forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = chaves.publicKey;
  cert.serialNumber = "01";
  const ate = opts.validoAte ?? new Date(Date.now() + 365 * 24 * 3600 * 1000);
  cert.validity.notBefore = new Date(ate.getTime() - 2 * 365 * 24 * 3600 * 1000);
  cert.validity.notAfter = ate;
  const attrs = [{ name: "commonName", value: opts.cn ?? "EMPRESA TESTE LTDA:12345678000195" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(chaves.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], senha, { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary");
}
