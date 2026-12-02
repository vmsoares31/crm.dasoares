import { describe, expect, it } from "vitest";

import { montarLinkSenha, tokenDoLink } from "@/domain/link-senha";

describe("tokenDoLink (link de e-mail que só é validado no clique em Salvar)", () => {
  it("lê token_hash e tipo de recuperação", () => {
    expect(tokenDoLink(new URLSearchParams("token_hash=abc123&type=recovery"))).toEqual({ tokenHash: "abc123", tipo: "recovery" });
  });

  it("aceita convite de funcionário", () => {
    expect(tokenDoLink(new URLSearchParams("token_hash=xyz&type=invite"))).toEqual({ tokenHash: "xyz", tipo: "invite" });
  });

  it("recusa tipo fora de recovery/invite", () => {
    expect(tokenDoLink(new URLSearchParams("token_hash=abc&type=magiclink"))).toBeNull();
    expect(tokenDoLink(new URLSearchParams("token_hash=abc"))).toBeNull();
  });

  it("sem token devolve null", () => {
    expect(tokenDoLink(new URLSearchParams("type=recovery"))).toBeNull();
    expect(tokenDoLink(new URLSearchParams("token_hash=%20&type=recovery"))).toBeNull();
  });
});

describe("montarLinkSenha (link gerado na tela Usuários)", () => {
  it("monta /definir-senha com token_hash e type, lido de volta por tokenDoLink", () => {
    const url = montarLinkSenha("https://crm.exemplo.com.br/definir-senha", "a+b/c=", "recovery");
    expect(url).toBe("https://crm.exemplo.com.br/definir-senha?token_hash=a%2Bb%2Fc%3D&type=recovery");
    expect(tokenDoLink(new URL(url).searchParams)).toEqual({ tokenHash: "a+b/c=", tipo: "recovery" });
  });
});
