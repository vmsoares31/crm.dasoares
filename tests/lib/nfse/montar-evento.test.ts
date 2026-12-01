import { describe, expect, it } from "vitest";

import { assinarXml } from "@/lib/nfse/assinar";
import { carregarCertificado } from "@/lib/nfse/certificado";
import { montarPedidoCancelamento } from "@/lib/nfse/montar-evento";
import { validarXsd } from "@/lib/nfse/validar-xsd";

import { gerarPfxTeste } from "./helpers/pfx-teste";

// cMun(7) + ambiente gerador(1) + tipo inscrição(1) + CNPJ(14) + restante(27) = 50
const CHAVE = "355030812" + "11222333000181" + "1".repeat(27);

const base = () => ({
  ambiente: "homologacao" as const,
  chaveAcesso: CHAVE,
  cnpjAutor: "12345678000195",
  emitidoEm: new Date("2026-12-01T13:00:00-03:00"),
  codigoMotivo: 1 as const,
  motivo: "Erro na emissão da nota de teste",
});

describe("montarPedidoCancelamento", () => {
  it("Id = PRE + chave(50) + 101101 e valida no XSD pedRegEvento", async () => {
    const { id, xml } = montarPedidoCancelamento(base());
    expect(id).toBe("PRE" + CHAVE + "101101");
    expect(xml).toContain("<xDesc>Cancelamento de NFS-e</xDesc><cMotivo>1</cMotivo>");
    expect(xml).toContain("<CNPJAutor>12345678000195</CNPJAutor>");
    expect(xml).toContain("<tpAmb>2</tpAmb>");
    expect(await validarXsd(xml, "pedRegEvento")).toEqual({ valido: true });
  });

  it("assinado continua válido no XSD", async () => {
    const cert = carregarCertificado(gerarPfxTeste(), "1234");
    const assinado = assinarXml(montarPedidoCancelamento(base()).xml, "infPedReg", cert);
    expect(await validarXsd(assinado, "pedRegEvento")).toEqual({ valido: true });
  });

  it("começa com a declaração XML UTF-8 (E1229)", () => {
    expect(montarPedidoCancelamento(base()).xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><pedRegEvento ')).toBe(true);
  });

  it("motivo com menos de 15 caracteres → erro local", () => {
    expect(() => montarPedidoCancelamento({ ...base(), motivo: "curto" })).toThrow(/15/);
  });

  it("chave com tamanho errado → erro local", () => {
    expect(() => montarPedidoCancelamento({ ...base(), chaveAcesso: "123" })).toThrow(/50/);
  });
});

describe("cancelamento em produção", () => {
  it("valida no XSD de produção", async () => {
    const { xml } = montarPedidoCancelamento({ ...base(), ambiente: "producao" });
    expect(await validarXsd(xml, "pedRegEvento", "producao", new Date("2026-12-01T12:00:00-03:00"))).toEqual({ valido: true });
  });
});
