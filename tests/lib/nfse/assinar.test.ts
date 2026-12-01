import { SignedXml } from "xml-crypto";
import { describe, expect, it } from "vitest";

import { assinarXml } from "@/lib/nfse/assinar";
import { carregarCertificado } from "@/lib/nfse/certificado";
import { montarDps } from "@/lib/nfse/montar-dps";
import { validarXsd } from "@/lib/nfse/validar-xsd";

import { dadosEscritorio } from "./fixtures-dps";
import { gerarPfxTeste } from "./helpers/pfx-teste";

function verificarAssinatura(xml: string, certificadoPem: string): boolean {
  const assinatura = /<Signature[\s\S]*<\/Signature>/.exec(xml)?.[0];
  if (!assinatura) return false;
  const sig = new SignedXml({ publicCert: certificadoPem });
  sig.loadSignature(assinatura);
  try {
    return sig.checkSignature(xml);
  } catch {
    return false;
  }
}

const cert = () => carregarCertificado(gerarPfxTeste(), "1234");

describe("assinarXml", () => {
  it("assina infDPS, referencia o Id, a assinatura confere e valida no XSD", async () => {
    const c = cert();
    const { id, xml } = montarDps(dadosEscritorio());
    const assinado = assinarXml(xml, "infDPS", c);
    expect(assinado).toContain(`URI="#${id}"`);
    expect(assinado).toMatch(/<\/infDPS><Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">/);
    expect(assinado).toContain("<X509Certificate>");
    expect(verificarAssinatura(assinado, c.certificadoPem)).toBe(true);
    expect(await validarXsd(assinado, "DPS")).toEqual({ valido: true });
  });

  it("mantém a declaração XML no documento assinado", () => {
    expect(assinarXml(montarDps(dadosEscritorio()).xml, "infDPS", cert()).startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it("alterar um byte do conteúdo invalida a assinatura", () => {
    const c = cert();
    const assinado = assinarXml(montarDps(dadosEscritorio()).xml, "infDPS", c);
    expect(verificarAssinatura(assinado.replace("200.58", "200.59"), c.certificadoPem)).toBe(false);
  });

  it("acentos e & na descrição não quebram a assinatura", () => {
    const c = cert();
    const d = dadosEscritorio();
    d.servico.descricao = "Serviços contábeis & extras — competência 11/2026";
    expect(verificarAssinatura(assinarXml(montarDps(d).xml, "infDPS", c), c.certificadoPem)).toBe(true);
  });
});
