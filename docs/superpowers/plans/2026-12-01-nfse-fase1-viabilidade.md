# NFS-e Fase 1: motor base e prova de viabilidade (homologação). Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ter o núcleo do motor de emissão (certificado, DPS, assinatura, cliente da API e evento de cancelamento) e provar na **produção restrita** que o certificado do escritório emite, consulta e cancela NFS-e **do escritório** e **de um cliente via procuração**.

**Architecture:** Biblioteca só de servidor em `src/lib/nfse/`, feita de funções puras (montar XML, validar XSD, assinar, codificar) mais um cliente HTTP com mTLS que recebe o transporte por injeção, para ser testável. Nesta fase não há tela nem banco: um script (`scripts/nfse-prova-viabilidade.ts`) faz o ciclo completo e grava os artefatos para análise. As fases 2 a 6 do design ganham planos próprios depois do resultado.

**Tech Stack:** TypeScript, Node 22 (runtime `nodejs`), vitest, `node-forge` (PFX), `xml-crypto` (XMLDSig), `xmllint-wasm` (XSD), `undici` (mTLS), `node:zlib` (gzip).

**Spec:** `docs/superpowers/specs/2026-12-01-nfse-design.md` (§3, §6.7 e §8, passo 1)

## Global Constraints

- Código em `src/lib/nfse/` começa com `import "server-only";`, exceto os módulos puros importados pelos testes e scripts: nesses, **não** usar `server-only`, e os scripts os importam por caminho relativo (`../src/lib/nfse/...`), como `scripts/criar-admin.ts` faz com suas dependências.
- O ambiente desta fase é **sempre homologação**: `tpAmb = 2` e base `https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional`. O script recusa `producao`.
- Namespace da DPS: `http://www.sped.fazenda.gov.br/nfse`, `versao="1.01"`. Os XSD são os do pacote **produção restrita 20261124**.
- Município do escritório: IBGE `3550308`. Escritório: Simples Nacional, ME/EPP (`opSimpNac = 3`), ISS **não retido**.
- Dinheiro entra em centavos (`bigint`/`number` inteiro) e sai no XML com 2 casas e ponto (`20058` → `200.58`).
- O PFX e a senha vêm só de `.env.local` (`NFSE_PFX_PATH`, `NFSE_PFX_SENHA`), nunca vão para log, Git ou artefato gravado. `.env*` e `tmp/` já estão no `.gitignore`.
- Textos e mensagens de erro em pt-BR.

## Review Focus

1. **Timeout depois do envio** (a API pode ter autorizado sem a resposta chegar): nunca reenviar sem consultar `/dps/{id}` antes. O teste fica na Task 4 (`emitirComSeguranca`).
2. **Caracteres especiais** em razão social e descrição (`&`, `<`, aspas, acentos): o XML escapa, continua válido no XSD e a assinatura confere. Teste na Task 2 e na Task 3.
3. **Prestador com CNPJ diferente do certificado** (caso da procuração): nada no código local pode bloquear; só a API decide. Teste na Task 1 (`carregarCertificado` não compara CNPJ) e na Task 2.
4. **Certificado vencido, senha errada ou PFX inválido:** erro claro em pt-BR, antes de qualquer chamada. Teste na Task 1.
5. **Ambiente trocado** (XML com `tpAmb=1` indo para a homologação ou o inverso): o cliente recusa localmente. Teste na Task 4.

---

## Valores do protocolo a confirmar (Task 4, passo 1)

O manual em PDF não traz estes detalhes. São os valores esperados, a conferir no Swagger (`/docs`) da produção restrita com o certificado. Se algum divergir, corrija a constante em `src/lib/nfse/protocolo.ts` e registre a diferença em `docs/superpowers/specs/2026-12-01-nfse-design.md` §10 (seção nova "Achados da homologação").

| Item | Valor esperado |
|---|---|
| Envio da DPS | `POST /nfse`, corpo `{"dpsXmlGZipB64": "<gzip+base64 do XML assinado>"}` |
| Retorno de sucesso | JSON com `chaveAcesso`, `idDps`, `nfseXmlGZipB64`, `alertas` |
| Retorno de rejeição | JSON com `erros: [{codigo, descricao, complemento}]` (o manual cita as propriedades `Erros`/`Alertas`) |
| `Id` da DPS | `"DPS"` + cMun emissor (7) + tipo de inscrição (1 = CPF, 2 = CNPJ) + inscrição (14, zeros à esquerda) + série (5, zeros à esquerda) + nDPS (15, zeros à esquerda), **45 caracteres** |
| Assinatura | XMLDSig enveloped em `infDPS` (`Reference URI="#<Id>"`), C14N `http://www.w3.org/TR/2001/REC-xml-c14n-20010315`, transforms enveloped + C14N, `rsa-sha256`/`sha256` (aceitar `rsa-sha1` se o Swagger exigir) |
| Cancelamento | `POST /nfse/{chave}/eventos`, corpo `{"pedidoRegistroEventoXmlGZipB64": ...}`, evento `e101101`, `Id` = `"PRE"` + chave (50) + código do evento (6) |
| DANFSe | `GET https://adn.producaorestrita.nfse.gov.br/danfse/{chave}` (PDF) |

---

### Task 1: Dependências, XSD e leitura do certificado

**Files:**
- Modify: `package.json` (dependências `node-forge`, `xml-crypto`, `xmllint-wasm`, `undici`; dev: `@types/node-forge`)
- Create: `src/lib/nfse/xsd/` (os 10 arquivos do pacote de produção restrita 20261124: `DPS_v1.01.xsd`, `NFSe_v1.01.xsd`, `pedRegEvento_v1.01.xsd`, `evento_v1.01.xsd`, `tiposComplexos_v1.01.xsd`, `tiposSimples_v1.01.xsd`, `tiposEventos_v1.01.xsd`, `CNC_v1.00.xsd`, `tiposCnc_v1.00.xsd`, `xmldsig-core-schema.xsd`), baixados de `https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas-xsd-producao-restrita-20261124.zip`, mais um `LEIAME.md` com a origem e a data
- Create: `src/lib/nfse/certificado.ts`
- Create: `tests/lib/nfse/helpers/pfx-teste.ts` (gera um PFX autoassinado com node-forge: CN `"EMPRESA TESTE LTDA:12345678000195"`, senha e validade configuráveis)
- Test: `tests/lib/nfse/certificado.test.ts`

**Interfaces:**
- Produces:
  - `type CertificadoA1 = { chavePrivadaPem: string; certificadoPem: string; cnpj: string | null; titular: string; validoAte: Date; pfx: Buffer; senha: string }`
  - `class CertificadoInvalidoError extends Error` com `motivo: "senha" | "formato" | "vencido"`
  - `carregarCertificado(pfx: Buffer, senha: string, agora?: Date): CertificadoA1`
  - `gerarPfxTeste(opts?: { senha?: string; validoAte?: Date; cn?: string }): Buffer` (só para testes)

- [ ] **Step 1: Instalar dependências e copiar os XSD**

Run: `npm i node-forge xml-crypto xmllint-wasm undici && npm i -D @types/node-forge`, depois baixar e extrair o zip para `src/lib/nfse/xsd/`.
Expected: `ls src/lib/nfse/xsd` lista os 10 arquivos.

- [ ] **Step 2: Escrever os testes que falham**

```ts
describe("carregarCertificado", () => {
  it("lê titular, CNPJ do CN e validade", () => {
    const c = carregarCertificado(gerarPfxTeste({ senha: "1234" }), "1234");
    expect(c.cnpj).toBe("12345678000195");
    expect(c.titular).toBe("EMPRESA TESTE LTDA");
    expect(c.chavePrivadaPem).toContain("PRIVATE KEY");
  });
  it("senha errada → CertificadoInvalidoError motivo 'senha'", () => {
    expect(() => carregarCertificado(gerarPfxTeste({ senha: "1234" }), "x"))
      .toThrowError(expect.objectContaining({ motivo: "senha" }));
  });
  it("vencido → motivo 'vencido', com a data na mensagem dd/mm/aaaa", () => {
    const pfx = gerarPfxTeste({ validoAte: new Date("2026-01-31T12:00:00Z") });
    expect(() => carregarCertificado(pfx, "1234", new Date("2026-12-01")))
      .toThrowError(/31\/01\/2026/);
  });
  it("bytes que não são PFX → motivo 'formato'", () => {
    expect(() => carregarCertificado(Buffer.from("abc"), "1234"))
      .toThrowError(expect.objectContaining({ motivo: "formato" }));
  });
});
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run tests/lib/nfse/certificado.test.ts`
Expected: FAIL (módulo inexistente)

- [ ] **Step 4: Implementar `carregarCertificado` em `src/lib/nfse/certificado.ts`**

Usar `node-forge` (`pkcs12FromAsn1`). O CNPJ vem do CN no formato ICP-Brasil `NOME:CNPJ`; se não houver, `cnpj = null`. **Não** comparar com nenhum CNPJ de prestador (Review Focus 3).

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run tests/lib/nfse/certificado.test.ts`
Expected: PASS (4 testes)

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/lib/nfse tests/lib/nfse
git commit -m "feat(nfse): leitura do certificado A1 e esquemas XSD 1.01"
```

### Task 2: Montagem e validação da DPS

**Files:**
- Create: `src/lib/nfse/tipos.ts`, `src/lib/nfse/montar-dps.ts`, `src/lib/nfse/validar-xsd.ts`, `src/lib/nfse/xml.ts` (escape e formatação)
- Test: `tests/lib/nfse/montar-dps.test.ts`, `tests/lib/nfse/fixtures-dps.ts`

**Interfaces:**
- Consumes: XSD da Task 1
- Produces:
  - `type Ambiente = "homologacao" | "producao"`; `codigoAmbiente(a: Ambiente): 1 | 2`
  - `type DadosDps = { ambiente: Ambiente; serie: string; numero: number; emitidaEm: Date; competencia: string /* 'AAAA-MM' */; codigoMunicipioEmissor: string; prestador: { cnpj: string; inscricaoMunicipal?: string; nome?: string; email?: string; fone?: string; opSimpNac: 1 | 2 | 3; regApTribSN?: 1 | 2 | 3; regEspTrib: number }; tomador: { documento: string /* CPF 11 ou CNPJ 14 */; nome: string; inscricaoMunicipal?: string; email?: string; endereco?: { cep: string; codigoMunicipio: string; logradouro: string; numero: string; complemento?: string; bairro: string } }; servico: { codigoMunicipioPrestacao: string; cTribNac: string; cTribMun?: string; cNBS?: string; descricao: string }; valores: { servicoCentavos: number; tribIssqn: 1 | 2 | 3 | 4; tpRetIssqn: 1 | 2 | 3; aliquotaIss?: number }; ibscbs?: { cst: string; cClassTrib: string; cIndOp: string; indFinal: 0 | 1 } }`
  - `montarIdDps(d: Pick<DadosDps, "codigoMunicipioEmissor" | "prestador" | "serie" | "numero">): string`
  - `montarDps(d: DadosDps): { id: string; xml: string }` (XML sem assinatura, sem declaração `<?xml`)
  - `validarXsd(xml: string, esquema: "DPS" | "pedRegEvento"): Promise<{ valido: true } | { valido: false; erros: string[] }>`

- [ ] **Step 1: Escrever os testes que falham**

`fixtures-dps.ts` exporta `dadosEscritorio()` (prestador CNPJ fictício válido, Simples, tomador CNPJ, valor `20058`, competência `2026-11`, cTribNac `170201`) e `dadosProcuracao()` (prestador = outro CNPJ).

```ts
it("Id com 45 caracteres no formato DPS+mun+tipo+insc+serie+numero", () => {
  expect(montarIdDps({ codigoMunicipioEmissor: "3550308", prestador: { cnpj: "12345678000195" } as any, serie: "1", numero: 42 }))
    .toBe("DPS355030821234567800019500001000000000000042");
});
it("DPS do escritório valida no XSD", async () => {
  expect(await validarXsd(montarDps(dadosEscritorio()).xml, "DPS")).toEqual({ valido: true });
});
it("DPS com prestador ≠ certificado (procuração) valida e mantém o CNPJ do prestador", async () => {
  const { xml } = montarDps(dadosProcuracao());
  expect(xml).toContain(`<CNPJ>${dadosProcuracao().prestador.cnpj}</CNPJ>`);
  expect((await validarXsd(xml, "DPS")).valido).toBe(true);
});
it("valor em centavos sai com ponto e 2 casas", () => {
  expect(montarDps(dadosEscritorio()).xml).toContain("<vServ>200.58</vServ>");
});
it("competência 2026-11 sai como dCompet 2026-11-01 e tpAmb 2", () => {
  const { xml } = montarDps(dadosEscritorio());
  expect(xml).toContain("<dCompet>2026-11-01</dCompet>");
  expect(xml).toContain("<tpAmb>2</tpAmb>");
});
it("escapa & < e aspas e continua válido", async () => {
  const d = dadosEscritorio(); d.tomador.nome = `A & B <Ltda> "X"`; d.servico.descricao = "Honorários & extras";
  const { xml } = montarDps(d);
  expect(xml).toContain("A &amp; B &lt;Ltda&gt;");
  expect((await validarXsd(xml, "DPS")).valido).toBe(true);
});
it("sem ibscbs não há grupo IBSCBS; com ibscbs há e valida", async () => {
  expect(montarDps(dadosEscritorio()).xml).not.toContain("<IBSCBS>");
  const d = { ...dadosEscritorio(), ibscbs: { cst: "000", cClassTrib: "000001", cIndOp: "100301", indFinal: 0 as const } };
  const { xml } = montarDps(d);
  expect(xml).toContain("<IBSCBS>");
  expect((await validarXsd(xml, "DPS")).valido).toBe(true);
});
it("XSD acusa DPS inválida", async () => {
  const r = await validarXsd("<DPS xmlns=\"http://www.sped.fazenda.gov.br/nfse\" versao=\"1.01\"/>", "DPS");
  expect(r.valido).toBe(false);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/lib/nfse/montar-dps.test.ts`
Expected: FAIL (módulos inexistentes)

- [ ] **Step 3: Implementar `montarIdDps`, `montarDps` e `validarXsd`**

A ordem dos elementos segue `TCInfDPS` (`tpAmb, dhEmi, verAplic, serie, nDPS, dCompet, tpEmit, cLocEmi, prest, toma, serv, valores, IBSCBS`). `tpEmit = 1`, `verAplic = "CRM-DASOARES-1.0"`, `dhEmi` em ISO com fuso `-03:00`, recuado 1 minuto em relação a `emitidaEm` para não cair no futuro do servidor. `validarXsd` usa `xmllint-wasm`, passando o esquema principal e todos os `.xsd` de `src/lib/nfse/xsd/` como `preload`. Os códigos IBSCBS do teste são placeholders: se o XSD rejeitar o formato, use os valores do Anexo C e da tabela da NT 009 que o XSD aceita.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/lib/nfse/montar-dps.test.ts`
Expected: PASS (8 testes)

- [ ] **Step 5: Commit**

```bash
git add src/lib/nfse tests/lib/nfse
git commit -m "feat(nfse): montagem da DPS 1.01 com validação XSD e IBS/CBS opcional"
```

### Task 3: Assinatura XMLDSig

**Files:**
- Create: `src/lib/nfse/assinar.ts`
- Test: `tests/lib/nfse/assinar.test.ts`

**Interfaces:**
- Consumes: `CertificadoA1`, `gerarPfxTeste` (Task 1); `montarDps`, `validarXsd` (Task 2)
- Produces: `assinarXml(xml: string, elementoAssinado: "infDPS" | "infPedReg", cert: CertificadoA1): string` (a `<Signature>` entra como último filho do elemento raiz, irmão do elemento assinado); `ALGORITMO_ASSINATURA` exportado de `protocolo.ts`

- [ ] **Step 1: Escrever os testes que falham**

```ts
it("assina infDPS, referencia o Id e a assinatura confere", async () => {
  const cert = carregarCertificado(gerarPfxTeste(), "1234");
  const { id, xml } = montarDps(dadosEscritorio());
  const assinado = assinarXml(xml, "infDPS", cert);
  expect(assinado).toContain(`URI="#${id}"`);
  expect(verificarAssinatura(assinado, cert.certificadoPem)).toBe(true); // helper do teste com xml-crypto SignedXml.checkSignature
  expect((await validarXsd(assinado, "DPS")).valido).toBe(true);
});
it("alterar um byte do conteúdo invalida a assinatura", () => {
  const cert = carregarCertificado(gerarPfxTeste(), "1234");
  const assinado = assinarXml(montarDps(dadosEscritorio()).xml, "infDPS", cert);
  expect(verificarAssinatura(assinado.replace("200.58", "200.59"), cert.certificadoPem)).toBe(false);
});
it("acentos na descrição não quebram a assinatura", () => {
  const cert = carregarCertificado(gerarPfxTeste(), "1234");
  const d = dadosEscritorio(); d.servico.descricao = "Serviços contábeis — competência 11/2026";
  expect(verificarAssinatura(assinarXml(montarDps(d).xml, "infDPS", cert), cert.certificadoPem)).toBe(true);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/lib/nfse/assinar.test.ts`
Expected: FAIL

- [ ] **Step 3: Implementar `assinarXml` com `xml-crypto`**

Usar os algoritmos de `protocolo.ts` (tabela acima). Incluir `X509Certificate` no `KeyInfo`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/lib/nfse/assinar.test.ts`
Expected: PASS (3 testes)

- [ ] **Step 5: Commit**

```bash
git add src/lib/nfse tests/lib/nfse
git commit -m "feat(nfse): assinatura XMLDSig da DPS"
```

### Task 4: Cliente da API SEFIN com mTLS e envio seguro

**Files:**
- Create: `src/lib/nfse/protocolo.ts` (URLs por ambiente, nomes de campos, algoritmos; é a fonte única dos valores da tabela acima)
- Create: `src/lib/nfse/cliente-api.ts`
- Test: `tests/lib/nfse/cliente-api.test.ts`

**Interfaces:**
- Consumes: `CertificadoA1`, `Ambiente`
- Produces:
  - `type Transporte = (req: { metodo: "GET" | "POST" | "HEAD"; url: string; corpo?: unknown; timeoutMs: number }) => Promise<{ status: number; corpo: unknown; bytes?: Buffer }>`
  - `criarTransporteMtls(cert: CertificadoA1): Transporte` (`undici` `Agent` com `connect: { pfx, passphrase }`)
  - `codificarXml(xml: string): string` / `decodificarXml(b64: string): string` (gzip + base64)
  - `type ResultadoEmissao = { tipo: "autorizada"; chaveAcesso: string; nfseXml: string; alertas: unknown[] } | { tipo: "rejeitada"; erros: { codigo: string; descricao: string }[] } | { tipo: "indeterminada"; motivo: string }`
  - `criarClienteSefin(ambiente: Ambiente, transporte: Transporte)` → `{ emitir(xmlAssinado: string): Promise<ResultadoEmissao>; consultarDps(idDps: string): Promise<{ existe: false } | { existe: true; chaveAcesso: string }>; consultarNfse(chave: string): Promise<{ nfseXml: string }>; registrarEvento(chave: string, xmlAssinado: string): Promise<{ tipo: "registrado"; eventoXml: string } | { tipo: "rejeitado"; erros: { codigo: string; descricao: string }[] }>; baixarDanfse(chave: string): Promise<Buffer> }`
  - `emitirComSeguranca(cliente, idDps: string, xmlAssinado: string): Promise<ResultadoEmissao>`

- [ ] **Step 1: Confirmar o protocolo no Swagger da produção restrita**

Com o certificado do Victor (`.env.local`), rodar `npx tsx scripts/nfse-prova-viabilidade.ts --somente-swagger`. A opção é criada nesta task como esboço mínimo do script da Task 6: ela baixa o OpenAPI JSON de `/docs` via mTLS para `tmp/nfse-prova/swagger.json`. Conferir a tabela "Valores do protocolo" e ajustar `protocolo.ts`.
Expected: `tmp/nfse-prova/swagger.json` existe, e as diferenças ficam anotadas em §10 do design. Sem certificado disponível, seguir com os valores esperados e marcar o passo como pendente no relatório da task.

- [ ] **Step 2: Escrever os testes que falham (transporte falso)**

```ts
it("codificar/decodificar é ida e volta com acentos", () => {
  expect(decodificarXml(codificarXml("<a>ção</a>"))).toBe("<a>ção</a>");
});
it("201 com chaveAcesso → autorizada", async () => { /* transporte devolve { chaveAcesso, nfseXmlGZipB64 } */ });
it("400 com erros → rejeitada com código e descrição", async () => {});
it("timeout/erro de rede → indeterminada (nunca rejeitada)", async () => {});
it("emitirComSeguranca: indeterminada e consultarDps acha → autorizada sem 2º POST", async () => {
  // conta os POST no transporte falso: espera 1
});
it("emitirComSeguranca: indeterminada e consultarDps não acha → reenvia o mesmo XML uma vez", async () => {
  // espera 2 POST com corpo idêntico
});
it("XML com tpAmb 1 num cliente de homologação → erro local, nenhum POST", async () => {});
it("URL base de homologação é sefin.producaorestrita.nfse.gov.br/API/SefinNacional", () => {});
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run tests/lib/nfse/cliente-api.test.ts`
Expected: FAIL

- [ ] **Step 4: Implementar `protocolo.ts`, `cliente-api.ts` e `emitirComSeguranca`**

Timeout de 30 s no envio e 15 s nas consultas. `HEAD /dps/{id}` com status 200 significa que existe; nesse caso, `GET /dps/{id}` traz a chave.

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run tests/lib/nfse/cliente-api.test.ts`
Expected: PASS (8 testes)

- [ ] **Step 6: Commit**

```bash
git add src/lib/nfse scripts tests/lib/nfse
git commit -m "feat(nfse): cliente da API SEFIN com mTLS e envio sem duplicidade"
```

### Task 5: Pedido de evento de cancelamento

**Files:**
- Create: `src/lib/nfse/montar-evento.ts`
- Test: `tests/lib/nfse/montar-evento.test.ts`

**Interfaces:**
- Consumes: `Ambiente`, `validarXsd`, `assinarXml` (com `"infPedReg"`)
- Produces: `montarPedidoCancelamento(p: { ambiente: Ambiente; chaveAcesso: string; cnpjAutor: string; emitidoEm: Date; codigoMotivo: 1 | 2 | 9; motivo: string }): { id: string; xml: string }`

- [ ] **Step 1: Escrever os testes que falham**

```ts
it("Id = PRE + chave(50) + 101101 e valida no XSD pedRegEvento", async () => {
  const { id, xml } = montarPedidoCancelamento({ ambiente: "homologacao", chaveAcesso: "3".repeat(50), cnpjAutor: "12345678000195", emitidoEm: new Date(), codigoMotivo: 1, motivo: "Erro na emissão da nota de teste" });
  expect(id).toBe("PRE" + "3".repeat(50) + "101101");
  expect((await validarXsd(xml, "pedRegEvento")).valido).toBe(true);
});
it("motivo com menos de 15 caracteres → erro local", () => {});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/lib/nfse/montar-evento.test.ts`
Expected: FAIL

- [ ] **Step 3: Implementar seguindo `TCInfPedReg` / `e101101` do XSD**

`cnpjAutor` é o CNPJ do **certificado** (o escritório), também no cancelamento de nota de cliente. Se a homologação exigir o CNPJ do prestador, a Task 6 registra o achado.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/lib/nfse/montar-evento.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/nfse tests/lib/nfse
git commit -m "feat(nfse): pedido de evento de cancelamento"
```

### Task 6: Script da prova de viabilidade e relatório (portão da Fase 1)

**Files:**
- Create/complete: `scripts/nfse-prova-viabilidade.ts`
- Modify: `.env.example` (adicionar `NFSE_PFX_PATH=`, `NFSE_PFX_SENHA=`, com o comentário "somente servidor/scripts; nunca commitar")
- Modify: `docs/superpowers/specs/2026-12-01-nfse-design.md` (nova §10 "Achados da homologação")

**Interfaces:**
- Consumes: tudo das Tasks 1 a 5
- Produces: `npx tsx scripts/nfse-prova-viabilidade.ts --prestador <escritorio|CNPJ> --tomador <CNPJ> --valor <centavos> --ctribnac <6 dígitos> [--numero <nDPS>] [--cancelar] [--somente-swagger]`

- [ ] **Step 1: Implementar o script**

Ele carrega o `.env.local` (padrão de `scripts/criar-admin.ts`), lê o PFX, recusa um ambiente diferente de homologação e executa: montar, validar XSD, assinar, `emitirComSeguranca`, consultar a NFS-e, baixar o DANFSe e, com `--cancelar`, cancelar. Grava `dps.xml`, `nfse.xml`, `danfse.pdf`, `evento.xml` e `resultado.json` em `tmp/nfse-prova/<data-hora>-<prestador>/`. No terminal, mostra só a situação, a chave e os erros (nunca a senha nem o PFX). Para o prestador cliente, `opSimpNac` e `regApTribSN` vêm de argumentos (`--simples 3`). O número da DPS vem de `--numero` (padrão: timestamp em segundos, para não repetir em testes).

- [ ] **Step 2: Rodar o teste completo da suíte**

Run: `npm test`
Expected: PASS, todas as suítes, inclusive as que já existiam.

- [ ] **Step 3: Rodada real 1, nota do escritório**

Run (Victor, com o certificado no `.env.local`): `npx tsx scripts/nfse-prova-viabilidade.ts --prestador escritorio --tomador <CNPJ de um cliente> --valor 100 --ctribnac <código do escritório> --cancelar`
Expected: `autorizada`, chave com 50 dígitos, `danfse.pdf` aberto corretamente e cancelamento `registrado`.

- [ ] **Step 4: Rodada real 2, nota de cliente via procuração**

Run: `npx tsx scripts/nfse-prova-viabilidade.ts --prestador <CNPJ do cliente com procuração> --simples 3 --tomador <CNPJ> --valor 100 --ctribnac <código do cliente> --cancelar`
Expected: `autorizada` e cancelamento `registrado`. **Se for rejeitada por falta de permissão ou procuração, PARAR**: registrar o código e a mensagem e levar ao Victor antes de qualquer plano das fases 2 a 6 (design §8, passo 1).

- [ ] **Step 5: Registrar os achados**

Escrever a §10 do design: valores do protocolo confirmados ou corrigidos, resultado das duas rodadas (chaves das notas de teste) e qualquer regra nova da API (por exemplo, o autor do evento).

- [ ] **Step 6: Commit**

```bash
git add scripts/nfse-prova-viabilidade.ts .env.example docs/superpowers/specs/2026-12-01-nfse-design.md
git commit -m "feat(nfse): prova de viabilidade em homologação e achados"
```
