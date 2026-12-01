// Cofre AES-256-GCM para o certificado A1 e sua senha (módulo puro). Formato: v1:<iv>:<tag>:<cifra>, em base64.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function chaveDe(chaveB64: string): Buffer {
  const k = Buffer.from(chaveB64 ?? "", "base64");
  if (k.length !== 32) {
    throw new Error("NFSE_CHAVE_CRIPTO inválida: precisa ter 32 bytes em base64.");
  }
  return k;
}

export function cifrar(dados: Buffer, chaveB64: string): string {
  const k = chaveDe(chaveB64);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const cifra = Buffer.concat([c.update(dados), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), cifra.toString("base64")].join(":");
}

export function decifrar(texto: string, chaveB64: string): Buffer {
  const k = chaveDe(chaveB64);
  const [versao, iv, tag, cifra] = texto.split(":");
  if (versao !== "v1" || !iv || !tag || cifra === undefined) throw new Error("Conteúdo cifrado em formato desconhecido.");
  const d = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(cifra, "base64")), d.final()]);
}
