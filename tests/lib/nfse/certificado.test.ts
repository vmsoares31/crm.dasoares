import { describe, expect, it } from "vitest";

import { carregarCertificado } from "@/lib/nfse/certificado";

import { gerarPfxTeste } from "./helpers/pfx-teste";

describe("carregarCertificado", () => {
  it("lê titular, CNPJ do CN e validade", () => {
    const c = carregarCertificado(gerarPfxTeste({ senha: "1234" }), "1234");
    expect(c.cnpj).toBe("12345678000195");
    expect(c.titular).toBe("EMPRESA TESTE LTDA");
    expect(c.chavePrivadaPem).toContain("PRIVATE KEY");
    expect(c.certificadoPem).toContain("BEGIN CERTIFICATE");
    expect(c.validoAte).toBeInstanceOf(Date);
  });

  it("CN sem CNPJ → cnpj null", () => {
    const c = carregarCertificado(gerarPfxTeste({ cn: "FULANO" }), "1234");
    expect(c.cnpj).toBeNull();
    expect(c.titular).toBe("FULANO");
  });

  it("senha errada → CertificadoInvalidoError motivo 'senha'", () => {
    expect(() => carregarCertificado(gerarPfxTeste({ senha: "1234" }), "x")).toThrowError(
      expect.objectContaining({ motivo: "senha" }),
    );
  });

  it("vencido → motivo 'vencido', com a data na mensagem dd/mm/aaaa", () => {
    const pfx = gerarPfxTeste({ validoAte: new Date("2026-01-31T12:00:00Z") });
    expect(() => carregarCertificado(pfx, "1234", new Date("2026-12-01"))).toThrowError(/31\/01\/2026/);
    expect(() => carregarCertificado(pfx, "1234", new Date("2026-12-01"))).toThrowError(
      expect.objectContaining({ motivo: "vencido" }),
    );
  });

  it("bytes que não são PFX → motivo 'formato'", () => {
    expect(() => carregarCertificado(Buffer.from("abc"), "1234")).toThrowError(
      expect.objectContaining({ motivo: "formato" }),
    );
  });
});
