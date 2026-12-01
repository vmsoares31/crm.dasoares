import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { validarCertificadoDoEscritorio } from "@/lib/nfse/certificado";
import { cifrar, decifrar } from "@/lib/nfse/cofre";

import { gerarPfxTeste } from "./helpers/pfx-teste";

const chave = () => randomBytes(32).toString("base64");

describe("cofre", () => {
  it("cifrar/decifrar ida e volta, e IV diferente a cada vez", () => {
    const k = chave();
    const a = cifrar(Buffer.from("segredo"), k);
    const b = cifrar(Buffer.from("segredo"), k);
    expect(a).not.toBe(b);
    expect(a.startsWith("v1:")).toBe(true);
    expect(decifrar(a, k).toString()).toBe("segredo");
  });

  it("chave errada ou texto adulterado → erro", () => {
    const k = chave();
    const c = cifrar(Buffer.from("x"), k);
    expect(() => decifrar(c, chave())).toThrow();
    const partes = c.split(":");
    partes[3] = Buffer.from("adulterado").toString("base64");
    expect(() => decifrar(partes.join(":"), k)).toThrow();
  });

  it("chave com tamanho errado → erro claro", () => {
    expect(() => cifrar(Buffer.from("x"), "curta")).toThrow(/NFSE_CHAVE_CRIPTO/);
    expect(() => cifrar(Buffer.from("x"), "")).toThrow(/NFSE_CHAVE_CRIPTO/);
  });
});

describe("validarCertificadoDoEscritorio", () => {
  it("certificado de outro CNPJ é recusado com os dois CNPJs na mensagem", () => {
    const pfx = gerarPfxTeste(); // CNPJ 12345678000195
    expect(() => validarCertificadoDoEscritorio(pfx, "1234", "01496613000124")).toThrow(/12345678000195.*01496613000124/);
    expect(validarCertificadoDoEscritorio(pfx, "1234", "12.345.678/0001-95").cnpj).toBe("12345678000195");
  });
});
