import http2 from "node:http2";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { carregarCertificado } from "@/lib/nfse/certificado";
import { criarTransporteMtls } from "@/lib/nfse/cliente-api";

import { gerarPfxTeste } from "./helpers/pfx-teste";

// Servidor que imita a SEFIN: aceita HTTP/1.1, mas recusa HTTP/2 com HTTP_1_1_REQUIRED.
describe("criarTransporteMtls", () => {
  const cert = carregarCertificado(gerarPfxTeste(), "1234");
  let servidor: http2.Http2SecureServer;
  let url: string;
  const rejeitarOriginal = process.env.NODE_TLS_REJECT_UNAUTHORIZED;

  beforeAll(async () => {
    servidor = http2.createSecureServer({ key: cert.chavePrivadaPem, cert: cert.certificadoPem, allowHTTP1: true });
    servidor.on("stream", (stream) => stream.close(http2.constants.NGHTTP2_HTTP_1_1_REQUIRED));
    servidor.on("request", (req, res) => {
      if (req.httpVersion === "2.0") return;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, versao: req.httpVersion }));
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    url = `https://127.0.0.1:${(servidor.address() as AddressInfo).port}/x`;
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // certificado de teste autoassinado
  });

  afterAll(async () => {
    if (rejeitarOriginal === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = rejeitarOriginal;
    await new Promise((r) => servidor.close(r));
  });

  it("fala HTTP/1.1 com servidores que recusam HTTP/2", async () => {
    const r = await criarTransporteMtls(cert)({ metodo: "GET", url, timeoutMs: 5000 });
    expect(r.status).toBe(200);
    expect(r.corpo).toEqual({ ok: true, versao: "1.1" });
  });
});
