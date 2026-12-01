# NFS-e Fase 2: primeira emissão real pelo CRM. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Victor emite, pela tela do CRM, uma NFS-e avulsa do escritório ou de um cliente (via procuração), primeiro em homologação e depois em produção.

**Architecture:** Fatia vertical sobre o motor da fase 1 (`src/lib/nfse/`). Inclui:
- migração `0012_nfse.sql`: colunas fiscais, perfis de atividade, tomadores, notas, numeração, permissões e RLS;
- cofre AES-GCM para o certificado;
- domínio puro: alíquotas nominais do Simples, montagem de `DadosDps`, regras de bloqueio;
- serviço de emissão com dependências injetadas;
- telas: Escritório > Nota fiscal, seção Nota fiscal no cliente, e menu Notas fiscais (lista, nova nota, detalhe).

Ficam fora desta fase: faturamento em lote, IBS/CBS, tabelas oficiais de códigos e DANFSe (design §8).

**Tech Stack:** Next.js 15 (Server Actions, `runtime nodejs`), Supabase (Postgres, RLS, Storage), zod 4, vitest, motor `src/lib/nfse/*`.

**Spec:** `docs/superpowers/specs/2026-12-01-nfse-design.md` (§6.1–6.6, §6.9, §6.10, §10, §11)

## Global Constraints

- Dinheiro em `bigint` (centavos). Competência `'AAAA-MM'`. Toda tabela nova leva `id, criado_em, criado_por, atualizado_em, atualizado_por` e o trigger `private.tg_atualizado()` (padrão de `0001_schema.sql`). RLS no padrão de `0002_rls.sql` (`private.usuario_ativo()`, `private.tem_permissao(...)`).
- Interface em pt-BR; erros mostrados ao usuário em pt-BR. Server Actions retornam `{ ok?: boolean; erro?: string }`, como em `src/app/(app)/escritorio/actions.ts`.
- Permissões novas: `nfse.emitir` (administrador e colaborador); `nfse.cancelar` e `nfse.configurar` (administrador).
- **Ambiente padrão: `homologacao`.** Só `nfse.configurar` muda para `producao`, com confirmação digitada ("PRODUÇÃO"). Faixa no topo das telas de NFS-e: **HOMOLOGAÇÃO** em amarelo ou **PRODUÇÃO** em verde.
- PFX e senha nunca vão para o navegador, logs ou Git. O PFX fica cifrado com AES-256-GCM e `NFSE_CHAVE_CRIPTO` (32 bytes em base64, só no servidor) no bucket privado `nfse`. A senha fica cifrada numa coluna.
- `pTotTribSN` = alíquota **nominal** do Anexo/faixa (LC 123/2006), só para ME/EPP (`opSimpNac` = 3). MEI e não optantes não enviam o campo (§11).
- Prestador do Lucro Presumido ou Real com município 3550308 → bloqueio com o texto exato **"Este prestador emite pela Nota Fiscal Paulistana."**
- Nota de cliente (via procuração): sem consulta nem cancelamento pela API. O CRM oferece **"Marcar como cancelada no portal"**. Notas do escritório cancelam pela API (§11).
- XMLs ficam em colunas `text` de `nfse_notas`. *Ruling do plano:* nada de Storage para XML, porque têm poucos KB e isso simplifica.

## Review Focus

1. **Duplo clique em "Emitir"** ou duas abas: uma nota nunca é enviada duas vezes. A action só envia nota em `rascunho` e a troca para `enviando` é condicional (`update ... where situacao = 'rascunho'`). Teste na Task 7.
2. **Mudança de ambiente com rascunho criado no outro:** o rascunho guarda o próprio `ambiente`, e a emissão usa o da nota, nunca o atual do escritório. Teste na Task 7.
3. **Certificado ausente, vencido ou de outro CNPJ:** a tela de nova nota mostra o motivo antes de emitir, e o upload recusa CNPJ diferente do escritório. Testes nas Tasks 3 e 7.
4. **Valor digitado "1.234,56" / "0" / vazio:** só aceita valor > 0, com conversão por `parseBRL`. Teste na Task 5.
5. **Perfil editado depois da emissão:** a nota mostra os códigos usados, da cópia em `dados`, não os do perfil atual. Teste na Task 6.

---

### Task 1: Domínio fiscal puro (alíquotas do Simples, regime e bloqueios)

**Files:**
- Create: `src/domain/nfse-fiscal.ts`
- Test: `tests/domain/nfse-fiscal.test.ts`

**Interfaces:**
- Produces:
  - `type AnexoSimples = "I" | "II" | "III" | "IV" | "V"`; `type FaixaSimples = 1 | 2 | 3 | 4 | 5 | 6`
  - `ALIQUOTAS_NOMINAIS: Record<AnexoSimples, readonly [number, number, number, number, number, number]>`
  - `aliquotaNominalSimples(anexo: AnexoSimples, faixa: FaixaSimples): number`
  - `type Regime = "mei" | "simples_nacional" | "lucro_presumido" | "lucro_real"`
  - `opSimpNacDoRegime(regime: Regime): 1 | 2 | 3`
  - `bloqueioEmissao(p: { regime: Regime | null; codigoMunicipio: string | null }): string | null`
  - `MUNICIPIO_SAO_PAULO = "3550308"`

- [ ] **Step 1: Escrever os testes que falham**

```ts
it("alíquotas nominais da LC 123 (Anexos III e V)", () => {
  expect(ALIQUOTAS_NOMINAIS.III).toEqual([6, 11.2, 13.5, 16, 21, 33]);
  expect(ALIQUOTAS_NOMINAIS.V).toEqual([15.5, 18, 19.5, 20.5, 23, 30.5]);
  expect(ALIQUOTAS_NOMINAIS.I).toEqual([4, 7.3, 9.5, 10.7, 14.3, 19]);
  expect(ALIQUOTAS_NOMINAIS.II).toEqual([4.5, 7.8, 10, 11.2, 14.7, 30]);
  expect(ALIQUOTAS_NOMINAIS.IV).toEqual([4.5, 9, 10.2, 14, 22, 33]);
  expect(aliquotaNominalSimples("III", 1)).toBe(6);
});
it("opSimpNac por regime", () => {
  expect(opSimpNacDoRegime("mei")).toBe(2);
  expect(opSimpNacDoRegime("simples_nacional")).toBe(3);
  expect(opSimpNacDoRegime("lucro_presumido")).toBe(1);
});
it("bloqueia Presumido/Real em São Paulo com o texto exato", () => {
  expect(bloqueioEmissao({ regime: "lucro_presumido", codigoMunicipio: "3550308" })).toBe("Este prestador emite pela Nota Fiscal Paulistana.");
  expect(bloqueioEmissao({ regime: "lucro_real", codigoMunicipio: "3550308" })).toBe("Este prestador emite pela Nota Fiscal Paulistana.");
  expect(bloqueioEmissao({ regime: "simples_nacional", codigoMunicipio: "3550308" })).toBeNull();
  expect(bloqueioEmissao({ regime: "lucro_presumido", codigoMunicipio: "3509502" })).toBeNull();
});
it("sem regime ou sem município → bloqueio pedindo o cadastro", () => {
  expect(bloqueioEmissao({ regime: null, codigoMunicipio: "3550308" })).toMatch(/regime tributário/);
  expect(bloqueioEmissao({ regime: "simples_nacional", codigoMunicipio: null })).toMatch(/município/);
});
```

- [ ] **Step 2:** Run `npx vitest run tests/domain/nfse-fiscal.test.ts`. Expected: FAIL (módulo inexistente).
- [ ] **Step 3:** Implementar `src/domain/nfse-fiscal.ts` com as tabelas do teste (LC 123/2006, redação da LC 155/2016).
- [ ] **Step 4:** Rodar de novo. Expected: PASS.
- [ ] **Step 5:** Commit `feat(nfse): alíquotas nominais do Simples, regime e bloqueios`.

### Task 2: Migração 0012 (banco da NFS-e) e tipos

**Files:**
- Create: `supabase/migrations/0012_nfse.sql`
- Modify: `src/db/database.types.ts` (regenerado), `src/domain/permissoes.ts` (novas `Acao`)
- Test: `tests/domain/permissoes.test.ts` (acrescentar)

**Interfaces:**
- Produces (SQL):
  - `escritorio` + `nfse_ambiente text not null default 'homologacao' check (in ('homologacao','producao'))`, `regime text default 'simples_nacional'` (mesmo check de `clientes.regime`), `codigo_municipio_ibge text not null default '3550308'`, `serie_dps text not null default '1'`, `simples_anexo text check (in ('I','II','III','IV','V'))`, `simples_faixa int check (between 1 and 6)`, `reg_ap_trib_sn int not null default 1 check (between 1 and 3)`, `nfse_cert_path text`, `nfse_cert_senha_cifrada text`, `nfse_cert_titular text`, `nfse_cert_cnpj text`, `nfse_cert_validade timestamptz`.
  - `clientes` + `codigo_municipio_ibge text`, `nfse_habilitado boolean not null default false`, `serie_dps text not null default '1'`, `simples_anexo`, `simples_faixa`, `reg_ap_trib_sn int not null default 1` (mesmos checks).
  - `perfis_atividade` (`cliente_id uuid null references clientes on delete cascade`, `nome text not null`, `c_trib_nac text not null check (~ '^[0-9]{6}$')`, `c_trib_mun text check (~ '^[0-9]{3}$')`, `c_nbs text check (~ '^[0-9]{9}$')`, `descricao_padrao text not null`, `trib_issqn int not null default 1 check (between 1 and 4)`, `tp_ret_issqn int not null default 1 check (between 1 and 3)`, `aliquota_iss numeric check (>= 0 and < 10)`, `favorito boolean not null default false`, `padrao boolean not null default false`, `ativo boolean not null default true`, `check (not padrao or favorito)`). Índices únicos parciais: um padrão ativo por titular, com `coalesce(cliente_id, '00000000-0000-0000-0000-000000000000')`.
  - `nfse_tomadores` (`cliente_id uuid not null references clientes on delete cascade`, `documento text not null check (~ '^([0-9]{11}|[0-9]{14})$')`, `nome text not null`, `inscricao_municipal text`, `email text`, `cep`, `codigo_municipio_ibge`, `logradouro`, `numero`, `complemento`, `bairro` (text, opcionais), `unique (cliente_id, documento)`).
  - `nfse_numeracao` (`prestador_chave text not null` (`'escritorio'` ou id do cliente), `ambiente text not null`, `serie text not null`, `ultimo bigint not null default 0`, `primary key (prestador_chave, ambiente, serie)`).
  - `nfse_notas` (`ambiente`, `origem text not null default 'pedido' check (in ('pedido','faturamento'))`, `prestador_cliente_id uuid null references clientes on delete restrict`, `tomador_cliente_id uuid null references clientes`, `tomador_id uuid null references nfse_tomadores`, `perfil_atividade_id uuid null references perfis_atividade on delete set null`, `serie text`, `n_dps bigint`, `id_dps text`, `competencia text not null` (check `AAAA-MM`), `valor_servico bigint not null check (> 0)`, `dados jsonb not null`, `situacao text not null default 'rascunho' check (in ('rascunho','enviando','autorizada','rejeitada','pendente_verificacao','cancelada'))`, `chave_acesso text unique`, `autorizada_em timestamptz`, `erros jsonb`, `dps_xml text`, `nfse_xml text`, `cancelada_em timestamptz`, `cancelamento_via text check (in ('api','portal'))`, `cancelamento_motivo text`, `unique (ambiente, id_dps)`).
  - `public.nfse_proximo_numero(p_prestador text, p_ambiente text, p_serie text) returns bigint`: `security definer`, `set search_path = ''`, recusa sem `private.tem_permissao('nfse.emitir')`, faz upsert com `ultimo = ultimo + 1` e devolve o número (atômico).
  - Permissões semeadas; RLS: select para `usuario_ativo`; insert/update de `perfis_atividade`, `nfse_tomadores` e campos fiscais conforme `nfse.emitir`/`nfse.configurar`; `nfse_notas` insert/update com `nfse.emitir`; sem delete em `nfse_notas`.
  - Bucket privado `nfse`: leitura e gravação só com `nfse.configurar` (políticas em `storage.objects`, como em `0005`).
- Produces (TS): `Acao` += `"nfse.emitir" | "nfse.cancelar" | "nfse.configurar"`.

- [ ] **Step 1:** Teste que falha em `tests/domain/permissoes.test.ts`: `expect(pode(["nfse.emitir"], "nfse.emitir")).toBe(true)`, com o tipo exigindo a nova `Acao` (o `tsc` acusa antes). Run `npx tsc --noEmit -p .`. Expected: erro de tipo em `permissoes.test.ts`.
- [ ] **Step 2:** Escrever `0012_nfse.sql` conforme as Interfaces e acrescentar as `Acao`.
- [ ] **Step 3:** Aplicar no Supabase **DEV** (`crm-dasoares-dev`, pelo MCP `apply_migration`) e regenerar `database.types.ts` (MCP `generate_typescript_types`). Expected: migração aplicada; o tipo `Tables<"nfse_notas">` existe.
- [ ] **Step 4:** Teste SQL rápido pelo MCP `execute_sql`, como usuário de serviço: `select public.nfse_proximo_numero('escritorio','homologacao','1')` duas vezes devolve números consecutivos. Depois apagar a linha de teste de `nfse_numeracao`. Expected: `n` e `n+1`.
- [ ] **Step 5:** Run `npx tsc --noEmit -p . && npx vitest run tests/domain/permissoes.test.ts`. Expected: sem erros; PASS.
- [ ] **Step 6:** Commit `feat(nfse): migração 0012 com cadastros fiscais, notas e permissões`.

### Task 3: Cofre do certificado e carga no servidor

**Files:**
- Create: `src/lib/nfse/cofre.ts` (puro), `src/db/nfse-certificado.ts` (`server-only`)
- Modify: `.env.example` (`NFSE_CHAVE_CRIPTO=` com comentário "32 bytes base64; gere com: node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"")
- Test: `tests/lib/nfse/cofre.test.ts`

**Interfaces:**
- Consumes: `carregarCertificado`, `CertificadoA1`, `CertificadoInvalidoError` (fase 1)
- Produces:
  - `cifrar(dados: Buffer, chaveB64: string): string` (formato `v1:<iv b64>:<tag b64>:<cifra b64>`); `decifrar(texto: string, chaveB64: string): Buffer`
  - `validarCertificadoDoEscritorio(pfx: Buffer, senha: string, cnpjEscritorio: string, agora?: Date): CertificadoA1`: lança `CertificadoInvalidoError("formato", "O certificado é do CNPJ X, mas o escritório é Y.")` se o CNPJ diferir
  - `obterCertificadoEscritorio(): Promise<CertificadoA1>` (server: lê path e senha cifrada, baixa do bucket `nfse` com o service client, decifra e chama `carregarCertificado`); erro "Certificado do escritório não cadastrado." se não houver
  - `salvarCertificadoEscritorio(pfx: Buffer, senha: string): Promise<{ titular: string; validoAte: Date }>`

- [ ] **Step 1: Testes que falham**

```ts
it("cifrar/decifrar ida e volta, e IV diferente a cada vez", () => {
  const k = randomBytes(32).toString("base64");
  const a = cifrar(Buffer.from("segredo"), k), b = cifrar(Buffer.from("segredo"), k);
  expect(a).not.toBe(b);
  expect(decifrar(a, k).toString()).toBe("segredo");
});
it("chave errada ou texto adulterado → erro", () => {
  const k = randomBytes(32).toString("base64");
  const c = cifrar(Buffer.from("x"), k);
  expect(() => decifrar(c, randomBytes(32).toString("base64"))).toThrow();
  expect(() => decifrar(c.slice(0, -2) + "AA", k)).toThrow();
});
it("chave com tamanho errado → erro claro", () => {
  expect(() => cifrar(Buffer.from("x"), "curta")).toThrow(/NFSE_CHAVE_CRIPTO/);
});
it("certificado de outro CNPJ é recusado com os dois CNPJs na mensagem", () => {
  const pfx = gerarPfxTeste(); // CNPJ 12345678000195
  expect(() => validarCertificadoDoEscritorio(pfx, "1234", "01496613000124")).toThrow(/12345678000195.*01496613000124/);
  expect(validarCertificadoDoEscritorio(pfx, "1234", "12345678000195").cnpj).toBe("12345678000195");
});
```

- [ ] **Step 2:** Run `npx vitest run tests/lib/nfse/cofre.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar `cofre.ts` (`node:crypto` aes-256-gcm, IV de 12 bytes) e `validarCertificadoDoEscritorio` (pode ficar em `cofre.ts` ou `certificado.ts`; exportar de `src/lib/nfse/certificado.ts`). Implementar `src/db/nfse-certificado.ts`.
- [ ] **Step 4:** Rodar de novo. Expected: PASS.
- [ ] **Step 5:** Commit `feat(nfse): cofre AES-GCM e guarda do certificado do escritório`.

### Task 4: Tela Escritório > Nota fiscal (parâmetros, certificado e ambiente)

**Files:**
- Create: `src/domain/nfse-schemas.ts` (esquemas zod de parâmetros, perfil, tomador e nota; os testes de perfil, tomador e nota entram nas Tasks 5 e 6), `src/app/(app)/escritorio/nota-fiscal/page.tsx`, `.../actions.ts`, `.../formulario-parametros.tsx`, `.../certificado.tsx`, `.../ambiente.tsx`, `src/components/faixa-ambiente.tsx`
- Modify: `src/app/(app)/escritorio/page.tsx` (link "Nota fiscal"), `src/db/escritorio.ts` (se precisar de select das colunas novas)
- Test: `tests/domain/nfse-schemas.test.ts`

**Interfaces:**
- Produces:
  - `parametrosFiscaisSchema` → `{ regime: Regime; codigo_municipio_ibge: string /* 7 dígitos */; inscricao_municipal: string; serie_dps: string /* 1..5 dígitos */; simples_anexo: AnexoSimples | null; simples_faixa: FaixaSimples | null; reg_ap_trib_sn: 1|2|3 }`, com refino: `simples_nacional` exige anexo e faixa
  - Actions: `salvarParametrosFiscais`, `enviarCertificado` (FormData `certificado` .pfx/.p12 até 50 KB + `senha`), `alterarAmbiente` (FormData `ambiente`, `confirmacao`); todas exigem `nfse.configurar`, gravam auditoria (`nfse.parametros`, `nfse.certificado` sem a senha, `nfse.ambiente`)
  - `<FaixaAmbiente ambiente={...} />`

- [ ] **Step 1: Testes que falham (schema)**

```ts
it("Simples exige anexo e faixa", () => {
  expect(parametrosFiscaisSchema.safeParse({ regime: "simples_nacional", codigo_municipio_ibge: "3550308", inscricao_municipal: "", serie_dps: "1", reg_ap_trib_sn: "1" }).success).toBe(false);
  expect(parametrosFiscaisSchema.safeParse({ regime: "simples_nacional", codigo_municipio_ibge: "3550308", inscricao_municipal: "", serie_dps: "1", simples_anexo: "III", simples_faixa: "1", reg_ap_trib_sn: "1" }).success).toBe(true);
});
it("município com 7 dígitos e série com até 5 dígitos", () => {
  const base = { regime: "mei", inscricao_municipal: "", reg_ap_trib_sn: "1" };
  expect(parametrosFiscaisSchema.safeParse({ ...base, codigo_municipio_ibge: "355030", serie_dps: "1" }).success).toBe(false);
  expect(parametrosFiscaisSchema.safeParse({ ...base, codigo_municipio_ibge: "3550308", serie_dps: "123456" }).success).toBe(false);
  expect(parametrosFiscaisSchema.safeParse({ ...base, codigo_municipio_ibge: "3550308", serie_dps: "A1" }).success).toBe(false);
});
it("troca para produção exige confirmação digitada", () => {
  expect(confirmacaoAmbienteValida("producao", "producao")).toBe(false);
  expect(confirmacaoAmbienteValida("producao", "PRODUÇÃO")).toBe(true);
  expect(confirmacaoAmbienteValida("homologacao", "")).toBe(true);
});
```

- [ ] **Step 2:** Run `npx vitest run tests/domain/nfse-schemas.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar o schema, `confirmacaoAmbienteValida(destino, texto): boolean`, as actions e a página. A página tem três cards: "Parâmetros fiscais", "Certificado digital" (titular, CNPJ, validade e aviso amarelo se faltarem ≤ 30 dias) e "Ambiente" (atual, botão de troca com campo de confirmação). A página exige `nfse.configurar` para editar; os demais veem só leitura.
- [ ] **Step 4:** Rodar o teste. Expected: PASS. Run `npx tsc --noEmit -p . && npx eslint src/app/(app)/escritorio/nota-fiscal`. Expected: sem erros.
- [ ] **Step 5:** Commit `feat(nfse): tela do escritório com parâmetros, certificado e ambiente`.

### Task 5: Perfis de atividade e cadastro fiscal do cliente (com tomadores)

**Files:**
- Create: `src/db/perfis-atividade.ts`, `src/db/nfse-tomadores.ts`, `src/app/(app)/nfse/perfis-actions.ts`, `src/components/nfse/perfis-atividade.tsx` (lista + formulário, reutilizado no escritório e no cliente), `src/app/(app)/clientes/[id]/nota-fiscal.tsx` (card: habilitar NFS-e, parâmetros fiscais, perfis e tomadores), `src/app/(app)/clientes/[id]/nota-fiscal-actions.ts`
- Modify: `src/app/(app)/clientes/[id]/page.tsx` (incluir o card), `src/app/(app)/escritorio/nota-fiscal/page.tsx` (perfis do escritório), `src/domain/nfse-schemas.ts`
- Test: `tests/domain/nfse-schemas.test.ts` (acrescentar)

**Interfaces:**
- Produces:
  - `perfilAtividadeSchema` → `{ nome; c_trib_nac /*6*/; c_trib_mun?: /*3*/; c_nbs?: /*9*/; descricao_padrao; trib_issqn: 1-4; tp_ret_issqn: 1-3; aliquota_iss?: number; favorito: boolean; padrao: boolean }` (padrão ⇒ favorito)
  - `tomadorSchema` → `{ documento (CPF/CNPJ válido, só dígitos); nome; inscricao_municipal?; email?; cep?; codigo_municipio_ibge?; logradouro?; numero?; complemento?; bairro? }`
  - `valorNotaSchema` → string BRL → centavos > 0 (usa `parseBRL`)
  - `salvarPerfil(clienteId: string | null, perfilId: string | null, FormData)`: ao marcar padrão, desmarca o padrão anterior do mesmo titular na mesma action; `arquivarPerfil(perfilId)`; `salvarTomador(clienteId, FormData)`; `salvarFiscalCliente(clienteId, FormData)` (parâmetros fiscais + `nfse_habilitado`)
  - `listarPerfis(clienteId: string | null): Promise<PerfilAtividade[]>` (ordenados: padrão, favoritos, nome); `listarTomadores(clienteId)`

- [ ] **Step 1: Testes que falham**

```ts
it("perfil: códigos com tamanho certo", () => {
  const ok = { nome: "Contabilidade", c_trib_nac: "171901", c_trib_mun: "001", c_nbs: "113022100", descricao_padrao: "Serviços contábeis", trib_issqn: "1", tp_ret_issqn: "1" };
  expect(perfilAtividadeSchema.safeParse(ok).success).toBe(true);
  expect(perfilAtividadeSchema.safeParse({ ...ok, c_trib_nac: "17190" }).success).toBe(false);
  expect(perfilAtividadeSchema.safeParse({ ...ok, c_trib_mun: "171901001" }).success).toBe(false);
  expect(perfilAtividadeSchema.safeParse({ ...ok, c_nbs: "1.1302.21.00" }).data?.c_nbs).toBe("113022100");
});
it("perfil padrão é sempre favorito", () => {
  const r = perfilAtividadeSchema.parse({ nome: "X", c_trib_nac: "171901", descricao_padrao: "d", trib_issqn: "1", tp_ret_issqn: "1", padrao: "on" });
  expect(r.favorito).toBe(true);
});
it("tomador com CNPJ inválido é recusado; com pontuação é normalizado", () => {
  expect(tomadorSchema.safeParse({ documento: "11.111.111/1111-11", nome: "X" }).success).toBe(false);
  expect(tomadorSchema.parse({ documento: "42.199.453/0001-39", nome: "X" }).documento).toBe("42199453000139");
});
it("valor da nota: '1.234,56' → 123456; '0' e '' recusados", () => {
  expect(valorNotaSchema.parse("1.234,56")).toBe(123456);
  expect(valorNotaSchema.safeParse("0").success).toBe(false);
  expect(valorNotaSchema.safeParse("").success).toBe(false);
});
```

- [ ] **Step 2:** Run `npx vitest run tests/domain/nfse-schemas.test.ts`. Expected: FAIL nos novos testes.
- [ ] **Step 3:** Implementar schemas, db modules, actions (permissão `nfse.emitir` para perfis e tomadores de clientes; `nfse.configurar` para perfis do escritório; auditoria `nfse.perfil.salvar` e `nfse.tomador.salvar`) e componentes. O card do cliente mostra o aviso de bloqueio de `bloqueioEmissao` quando aplicável.
- [ ] **Step 4:** Rodar os testes. Expected: PASS. Run `npx tsc --noEmit -p .`. Expected: sem erros.
- [ ] **Step 5:** Commit `feat(nfse): perfis de atividade, tomadores e cadastro fiscal do cliente`.

### Task 6: Montagem dos dados da nota (domínio puro)

**Files:**
- Create: `src/domain/nfse-nota.ts`
- Test: `tests/domain/nfse-nota.test.ts`

**Interfaces:**
- Consumes: `DadosDps`, `Ambiente` (`src/lib/nfse/tipos.ts`); Task 1
- Produces:
  - `type PrestadorFiscal = { tipo: "escritorio" | "cliente"; clienteId: string | null; cnpj: string; inscricaoMunicipal: string | null; regime: Regime | null; codigoMunicipio: string | null; simplesAnexo: AnexoSimples | null; simplesFaixa: FaixaSimples | null; regApTribSN: 1|2|3; serie: string }`
  - `type PerfilParaNota = { c_trib_nac: string; c_trib_mun: string | null; c_nbs: string | null; trib_issqn: number; tp_ret_issqn: number; aliquota_iss: number | null }`
  - `type TomadorParaNota = { documento: string; nome: string; inscricaoMunicipal?: string; email?: string; endereco?: EnderecoNacional }`
  - `type DadosNota = { prestador: PrestadorFiscal; tomador: TomadorParaNota; perfil: PerfilParaNota; descricao: string; valorCentavos: number; competencia: string }` (a cópia que vai para `nfse_notas.dados`)
  - `montarDadosDps(nota: DadosNota, p: { ambiente: Ambiente; numero: number; emitidaEm: Date }): DadosDps`: lança `Error` com a mensagem de `bloqueioEmissao` quando aplicável
  - `resumoNota(dados: DadosNota): { codigos: string; prestador: string; tomador: string }` (para a tela de detalhe)

- [ ] **Step 1: Testes que falham**

```ts
const escritorio = (): DadosNota => ({ prestador: { tipo: "escritorio", clienteId: null, cnpj: "01496613000124", inscricaoMunicipal: null, regime: "simples_nacional", codigoMunicipio: "3550308", simplesAnexo: "III", simplesFaixa: 1, regApTribSN: 1, serie: "1" }, tomador: { documento: "66279139000124", nome: "Cliente X" }, perfil: { c_trib_nac: "171901", c_trib_mun: "001", c_nbs: "113022100", trib_issqn: 1, tp_ret_issqn: 1, aliquota_iss: null }, descricao: "Serviços contábeis", valorCentavos: 100, competencia: "2026-11" });

it("Simples Anexo III faixa 1 → opSimpNac 3 e percentual 6", () => {
  const d = montarDadosDps(escritorio(), { ambiente: "producao", numero: 7, emitidaEm: new Date() });
  expect(d.prestador.opSimpNac).toBe(3);
  expect(d.valores.percentualTributosSN).toBe(6);
  expect(d.ambiente).toBe("producao");
  expect(d.servico).toMatchObject({ cTribNac: "171901", cTribMun: "001", cNBS: "113022100", codigoMunicipioPrestacao: "3550308" });
  expect(d.codigoMunicipioEmissor).toBe("3550308");
});
it("MEI → opSimpNac 2 e sem percentual", () => {
  const n = escritorio(); n.prestador.regime = "mei";
  const d = montarDadosDps(n, { ambiente: "homologacao", numero: 1, emitidaEm: new Date() });
  expect(d.prestador.opSimpNac).toBe(2);
  expect(d.valores.percentualTributosSN).toBeUndefined();
});
it("Simples sem anexo/faixa → erro pedindo o cadastro", () => {
  const n = escritorio(); n.prestador.simplesAnexo = null;
  expect(() => montarDadosDps(n, { ambiente: "homologacao", numero: 1, emitidaEm: new Date() })).toThrow(/Anexo e a faixa do Simples/);
});
it("Presumido em SP → bloqueio Nota Paulistana", () => {
  const n = escritorio(); n.prestador.regime = "lucro_presumido";
  expect(() => montarDadosDps(n, { ambiente: "homologacao", numero: 1, emitidaEm: new Date() })).toThrow("Este prestador emite pela Nota Fiscal Paulistana.");
});
it("resumoNota usa a cópia gravada (perfil alterado depois não muda a nota)", () => {
  const n = escritorio();
  const copia = structuredClone(n);
  n.perfil.c_trib_nac = "999999";
  expect(resumoNota(copia).codigos).toContain("171901");
});
```

- [ ] **Step 2:** Run `npx vitest run tests/domain/nfse-nota.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar. A inscrição municipal do prestador entra no `DadosDps` só se preenchida.
- [ ] **Step 4:** Rodar de novo. Expected: PASS.
- [ ] **Step 5:** Commit `feat(nfse): montagem dos dados da nota a partir dos cadastros`.

### Task 7: Serviço de emissão e cancelamento (dependências injetadas)

**Files:**
- Create: `src/lib/nfse/servico-emissao.ts` (puro, recebe as dependências), `src/db/nfse-notas.ts` (`server-only`: repositório Supabase + `criarDependenciasReais()`)
- Test: `tests/lib/nfse/servico-emissao.test.ts`

**Interfaces:**
- Consumes: Tasks 3 e 6; fase 1 (`montarDps`, `validarXsd`, `assinarXml`, `criarClienteSefin`, `criarTransporteMtls`, `emitirComSeguranca`, `montarPedidoCancelamento`)
- Produces:
  - `type NotaRegistro = { id: string; ambiente: Ambiente; situacao: SituacaoNota; dados: DadosNota; serie: string | null; n_dps: number | null; id_dps: string | null; dps_xml: string | null; chave_acesso: string | null }`
  - `type SituacaoNota = "rascunho" | "enviando" | "autorizada" | "rejeitada" | "pendente_verificacao" | "cancelada"`
  - `type DepsEmissao = { repo: { obter(id): Promise<NotaRegistro>; reservarEnvio(id): Promise<boolean> /* rascunho|rejeitada → enviando, condicional */; gravarPreparo(id, p: { serie; n_dps; id_dps; dps_xml }): Promise<void>; gravarResultado(id, r: ResultadoEmissao): Promise<void>; gravarCancelamento(id, via: "api" | "portal", motivo: string): Promise<void> }; proximoNumero(prestadorChave: string, ambiente: Ambiente, serie: string): Promise<number>; certificado(): Promise<CertificadoA1>; clienteSefin(ambiente: Ambiente, cert: CertificadoA1): ClienteSefin; agora(): Date }`
  - `emitirNota(deps: DepsEmissao, notaId: string): Promise<ResultadoEmissao | { tipo: "ja_enviada" }>`. A nota `rejeitada` reaproveita o mesmo `n_dps`/`id_dps`; a `pendente_verificacao` vai direto para `emitirComSeguranca` com o `dps_xml` gravado.
  - `cancelarNota(deps, notaId: string, motivo: string): Promise<{ ok: true } | { ok: false; erro: string }>`: só para nota do escritório autorizada; nota de cliente → erro "Notas de clientes são canceladas no portal. Use 'Marcar como cancelada no portal'."
  - `marcarCanceladaNoPortal(deps, notaId: string, motivo: string)`: só para nota de cliente autorizada

- [ ] **Step 1: Testes que falham (repositório em memória + cliente SEFIN falso)**

```ts
it("emite: reserva, numera, assina, envia e grava autorizada com a chave", async () => {
  const { deps, repo } = cenario({ situacao: "rascunho" });
  const r = await emitirNota(deps, "n1");
  expect(r).toMatchObject({ tipo: "autorizada" });
  expect(repo.estado("n1")).toMatchObject({ situacao: "autorizada", n_dps: 1, chave_acesso: CHAVE });
  expect(repo.estado("n1").dps_xml).toContain("<pTotTribSN>6.00</pTotTribSN>");
});
it("duplo clique: a 2ª chamada não envia", async () => {
  const { deps, envios } = cenario({ situacao: "rascunho" });
  const [a, b] = await Promise.all([emitirNota(deps, "n1"), emitirNota(deps, "n1")]);
  expect([a.tipo, b.tipo].sort()).toEqual(["autorizada", "ja_enviada"]);
  expect(envios()).toBe(1);
});
it("usa o ambiente da nota, não outro", async () => {
  const { deps, ambientesUsados } = cenario({ situacao: "rascunho", ambiente: "homologacao" });
  await emitirNota(deps, "n1");
  expect(ambientesUsados()).toEqual(["homologacao"]);
});
it("rejeitada → reenvio reaproveita o mesmo n_dps", async () => {
  const { deps, repo } = cenario({ situacao: "rejeitada", n_dps: 5, serie: "1" });
  await emitirNota(deps, "n1");
  expect(repo.estado("n1").n_dps).toBe(5);
});
it("certificado indisponível → erro claro, nota volta a rascunho sem envio", async () => {
  const { deps, repo, envios } = cenario({ situacao: "rascunho", certificadoFalha: "Certificado do escritório não cadastrado." });
  await expect(emitirNota(deps, "n1")).rejects.toThrow("Certificado do escritório não cadastrado.");
  expect(repo.estado("n1").situacao).toBe("rascunho");
  expect(envios()).toBe(0);
});
it("cancelar nota de cliente pela API é recusado com orientação", async () => {
  const { deps } = cenario({ situacao: "autorizada", prestadorCliente: true });
  expect(await cancelarNota(deps, "n1", "Erro na emissão da nota")).toEqual({ ok: false, erro: "Notas de clientes são canceladas no portal. Use 'Marcar como cancelada no portal'." });
});
it("cancelar nota do escritório registra o evento e grava cancelada via api", async () => {
  const { deps, repo } = cenario({ situacao: "autorizada" });
  expect(await cancelarNota(deps, "n1", "Erro na emissão da nota")).toEqual({ ok: true });
  expect(repo.estado("n1")).toMatchObject({ situacao: "cancelada", cancelamento_via: "api" });
});
```

(`cenario()` é um helper do teste: repositório em memória com `reservarEnvio` condicional, certificado de `gerarPfxTeste` com CNPJ igual ao prestador, e `clienteSefin` falso que conta envios e registra o ambiente.)

- [ ] **Step 2:** Run `npx vitest run tests/lib/nfse/servico-emissao.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar `servico-emissao.ts` e `src/db/nfse-notas.ts`. No repositório real, `reservarEnvio` é `update nfse_notas set situacao='enviando' where id=$1 and situacao in ('rascunho','rejeitada') returning id`; `proximoNumero` chama `rpc('nfse_proximo_numero')`; `prestadorChave` = `'escritorio'` ou o id do cliente; `certificado` = `obterCertificadoEscritorio`; `clienteSefin` = `criarClienteSefin(amb, criarTransporteMtls(cert))`. Se a preparação falhar antes do envio, a nota volta para o estado anterior.
- [ ] **Step 4:** Rodar de novo. Expected: PASS (7 testes).
- [ ] **Step 5:** Commit `feat(nfse): serviço de emissão e cancelamento sem duplicidade`.

### Task 8: Telas Notas fiscais (lista, nova nota, detalhe)

**Files:**
- Create: `src/app/(app)/notas-fiscais/page.tsx` (lista com filtro por situação e ambiente), `.../nova/page.tsx` + `.../nova/formulario-nota.tsx`, `.../[id]/page.tsx`, `.../actions.ts` (`criarRascunho`, `emitir`, `cancelar`, `marcarCanceladaPortal`), `.../[id]/xml/route.ts` (download do XML da NFS-e; exige usuário ativo)
- Modify: `src/components/layout/menu-lateral.tsx` (item "Notas fiscais", ícone `Receipt`, grupo financeiro)

**Interfaces:**
- Consumes: Tasks 4 a 7
- Produces: rota `/notas-fiscais`. Fluxo da nova nota:
  1. prestador (escritório ou cliente com `nfse_habilitado`);
  2. atividade (favoritos como botões, padrão pré-selecionado; "outros perfis");
  3. tomador (no escritório: busca em `clientes`; num cliente: agenda dele ou novo tomador);
  4. competência (padrão: mês anterior), descrição (do perfil, editável) e valor;
  5. "Salvar rascunho" ou "Emitir".

  O detalhe mostra a faixa de ambiente, a situação, a chave, os erros da API com código, os códigos usados (de `resumoNota(dados)`), o download do XML e as ações de cancelamento conforme o prestador.

- [ ] **Step 1:** Implementar as páginas e actions. `emitir` chama `emitirNota(criarDependenciasReais(), id)` e devolve `{ ok, erro }` com o texto da rejeição (`codigo — descricao`). Antes de emitir, a página de nova nota mostra o bloqueio (`bloqueioEmissao`) e o estado do certificado (ausente ou vencido) e desabilita "Emitir".
- [ ] **Step 2:** Run `npx tsc --noEmit -p . && npx eslint "src/app/(app)/notas-fiscais" && npm test`. Expected: sem erros; suíte verde.
- [ ] **Step 3:** Run `npm run build`. Expected: build conclui; as rotas `/notas-fiscais`, `/notas-fiscais/nova` e `/notas-fiscais/[id]` aparecem.
- [ ] **Step 4:** Commit `feat(nfse): telas de notas fiscais`.

### Task 9: Empacotamento, homologação pela tela e liberação para produção

**Files:**
- Modify: `next.config.ts` (`serverExternalPackages: ["xmllint-wasm", "xml-crypto", "node-forge"]`; `outputFileTracingIncludes` com `"/notas-fiscais/**": ["./src/lib/nfse/xsd/**/*", "./node_modules/xmllint-wasm/*.wasm"]`), `Dockerfile` (`COPY --from=build /app/src/lib/nfse/xsd ./src/lib/nfse/xsd`), `docs/deploy-easypanel.md` (migração 0012, `NFSE_CHAVE_CRIPTO`, bucket `nfse`), `.env.local` (Victor: `NFSE_CHAVE_CRIPTO`)

- [ ] **Step 1:** Ajustar a config e o Dockerfile. Run `npm run build` e depois `node .next/standalone/server.js` com `NFSE_XSD_DIR` **não** definido. Expected: a validação XSD funciona a partir da pasta copiada (verificar emitindo em homologação no passo 3).
- [ ] **Step 2:** Gerar `NFSE_CHAVE_CRIPTO` no `.env.local` (comando do `.env.example`, sem exibir o valor) e subir `npm run dev`. Em Escritório > Nota fiscal: parâmetros (Simples, Anexo III, faixa conforme o Victor informar, IM, série `1`), upload do certificado e perfil padrão "Serviços contábeis" (171901 / 001 / 113022100).
- [ ] **Step 3: Homologação pela tela.** Emitir 1 nota do escritório para 66.279.139/0001-24 e 1 nota do cliente 37.781.049/0001-39 para 42.199.453/0001-39, em homologação. Expected: as duas `autorizada` com chave; download do XML funciona; cancelar a do escritório pela API dá `cancelada`; "Marcar como cancelada no portal" funciona na do cliente.
- [ ] **Step 4: Portão para produção (o Victor decide).** Antes de trocar o ambiente: confirmar com o Victor (a) onde emitir (CRM local com o banco DEV ou o CRM publicado, o que exige aplicar a 0012 no Supabase de produção e publicar no Easypanel), (b) o tomador e o valor reais da primeira nota oficial. **Quem troca para PRODUÇÃO e clica em Emitir é o Victor.**
- [ ] **Step 5:** Commit `chore(nfse): empacotamento do motor e roteiro da primeira emissão`.
