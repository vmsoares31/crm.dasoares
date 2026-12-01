# Emissão de NFS-e no CRM: Design

Data: 01/12/2026 · Responsável: Victor Martins Soares (D.A. Soares Contabilidade)

## 1. Intenção e o porquê

A Receita Federal publicou as APIs do Sistema Nacional NFS-e (SEFIN Nacional / ADN). O escritório quer emitir NFS-e **por um emissor próprio dentro do CRM**, sem contratar o Emissor do Nibo, em dois casos:

1. **Faturamento do escritório:** a NFS-e de honorários do escritório (prestador = D.A. Soares) para cada cliente, a partir das cobranças da competência.
2. **Notas pedidas pelos clientes:** o cliente pede por WhatsApp/e-mail e a equipe emite, no CRM, a nota **em nome do cliente** (prestador = cliente) para o tomador indicado.

Nos dois casos a conexão usa **só o certificado A1 do escritório**. Nas notas dos clientes, o escritório age como **procurador** (procuração eletrônica no Sistema Nacional). Não se guarda certificado de cliente.

Usuários: equipe interna. O cliente não acessa o CRM nesta versão.

## 2. Objetivos, não-objetivos e anti-objetivos

**Objetivos**
- Cadastrar no escritório e em cada cliente **perfis de atividade**, cada um com os códigos fiscais padrão: código de tributação nacional, código complementar municipal, item NBS, descrição padrão do serviço e tributação do ISS. É possível ter **vários perfis** e marcar **vários como favoritos**, sendo um deles o padrão.
- Emitir, consultar, baixar (XML e DANFSe em PDF) e cancelar NFS-e pela API nacional.
- Emitir o faturamento mensal do escritório em lote, a partir das cobranças da competência, com progresso visível e repetição só das notas que falharam.
- Emitir notas avulsas (pedidos de clientes) numa tela que já vem preenchida com o perfil favorito.
- Ter os campos de **IBS/CBS** prontos desde já, com a chave **"Informar IBS/CBS"** igual à do portal: desligada por padrão, porque o preenchimento só será obrigatório em 2027.

**Não-objetivos (fora desta versão)**
- Acesso ou portal do cliente para pedir ou emitir notas (pode vir depois).
- Emitir pela **Nota Fiscal Paulistana** (sistema próprio de SP). Prestadores do Lucro Presumido ou Lucro Real com sede em São Paulo **não** podem emitir pelo emissor nacional (ver §3); o CRM bloqueia e avisa.
- NFS-e de substituição (`subst`/`finNFSe` de substituição). Na v1, corrige-se cancelando e emitindo nova nota.
- Emissão por tomador ou intermediário, comércio exterior, obra, evento, imóveis e condomínios (grupos da DPS que o escritório e os clientes atuais não usam).
- Consulta de CNPJ em base externa para preencher o tomador.
- Envio da nota por e-mail ao tomador (o PDF fica disponível para download; o envio continua pelos canais atuais).
- Distribuição de documentos pelo ADN (`/DFe/{NSU}`), ou seja, importar notas recebidas.

**Anti-objetivos (seria fracasso mesmo funcionando)**
- Emitir nota em **duplicidade** (por exemplo, por repetir o envio após um timeout). Cada DPS tem identificador único, e o reenvio sempre consulta antes.
- Emitir em **produção** achando que está em homologação, ou o contrário. O ambiente fica sempre visível na tela e em cada nota.
- O certificado do escritório (PFX ou senha) vazar para o navegador, para logs ou para o repositório.
- O faturamento mensal ficar mais trabalhoso do que emitir uma a uma no portal.
- Nota sair com código fiscal errado porque o perfil foi editado depois. Cada nota guarda uma cópia dos valores usados.

## 3. Restrições

- **Stack existente:** Next.js 15 (App Router, Server Actions) + Supabase (Postgres, Auth, Storage, RLS) em sa-east-1; Docker no Easypanel (servidor Node, **não** Edge). Dinheiro em `bigint` (centavos), competência `AAAA-MM`, colunas de auditoria e trigger `private.tg_atualizado()` em toda tabela (seguir `0001_schema.sql`). Interface em pt-BR.
- **Município:** escritório em **São Paulo/SP** (IBGE 3550308). São Paulo aderiu ao padrão nacional, mas manteve a Nota Paulistana. O emissor nacional é obrigatório em SP para **Simples Nacional (desde 01/11/2026)**, MEI e autônomos isentos; Lucro Presumido e Lucro Real seguem na Nota Paulistana. Regra no CRM: prestador com `regime` em (`lucro_presumido`, `lucro_real`) **e** município do prestador = São Paulo → emissão bloqueada com o aviso "Este prestador emite pela Nota Fiscal Paulistana". Para prestadores de **outros municípios**, consulta-se `GET /parametros_municipais/{codigoMunicipio}/convenio` antes da primeira emissão, e o resultado fica em cache (ver §6.7).
- **API nacional** (manuais de 03/11/2026; minuta ainda não homologada pelo CGNFS):
  - SEFIN Nacional, produção `https://sefin.nfse.gov.br/SefinNacional/`, homologação (produção restrita) `https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional/`.
  - `POST /nfse` (emissão síncrona a partir da DPS), `GET /nfse/{chaveAcesso}`, `GET|HEAD /dps/{id}`, `POST|GET /nfse/{chaveAcesso}/eventos`, `GET /parametros_municipais/...`.
  - DANFSe: `https://adn.nfse.gov.br/danfse/` (homologação: `adn.producaorestrita.nfse.gov.br/danfse/`).
  - Autenticação por **TLS mútuo com certificado ICP-Brasil** (e-CNPJ A1 do escritório). Mensagens em **JSON**; a DPS é **XML assinado (XMLDSig)**, enviada compactada e codificada no campo do JSON definido no Swagger (confirmar o nome exato do campo e o algoritmo de assinatura no Swagger e no manual da produção restrita).
  - Esquemas XSD v1.01 (pacote de produção restrita de 24/11/2026), namespace `http://www.sped.fazenda.gov.br/nfse`, com o grupo `IBSCBS` (Reforma Tributária, NT SE/CGNFS-e nº 009).
- **LGPD e segredos:** o PFX e a senha nunca vão para o cliente nem para o Git. Ficam criptografados (ver §6.2), e só o servidor os abre.
- **Prazo:** não há data fixa. A ordem de entrega está em §8.

## 4. Abordagens consideradas

| Abordagem | Prós | Contras |
|---|---|---|
| **1. Módulo `nfse` dentro do CRM (servidor Next/Node)** (escolhida) | Um só sistema; reaproveita banco, login, permissões, auditoria e a competência mensal; Node aceita certificado de cliente TLS e assinatura XML | A montagem e assinatura da DPS são código nosso, que precisa ser testado contra a homologação |
| 2. Microserviço separado de emissão | Isola o certificado | Dois deploys e duas bases de código, sem ganho real com o volume do escritório |
| 3. Supabase Edge Functions | Sem servidor para manter | O ambiente Deno tem limitações para mTLS com certificado de cliente e XMLDSig; descartada |

**Escolhida: 1**, pelo Victor.

## 5. Decisões do Victor

- Emissão própria pela API nacional, sem Nibo.
- Dois casos de uso: faturamento do escritório e notas pedidas pelos clientes.
- Notas de clientes emitidas **com o certificado do escritório, via procuração**.
- Perfis de atividade no escritório **e** em cada cliente, com código de tributação nacional, código complementar municipal e item NBS; vários perfis por empresa e **vários favoritos**.
- IBS/CBS implementados já, **opcionais** por chave "informar ou não", como no portal.
- Pedido do cliente chega por fora (WhatsApp/e-mail) e é digitado pela equipe; acesso do cliente fica para o futuro, se for conveniente.

## 6. Design

### 6.1 Ambiente e parâmetros

Novas colunas em `escritorio`:
- `nfse_ambiente` (`homologacao` | `producao`, padrão `homologacao`). Só administradores mudam, com confirmação. Uma faixa colorida no topo das telas de NFS-e mostra **HOMOLOGAÇÃO** (amarela) ou **PRODUÇÃO** (verde).
- `regime` (mesmos valores de `clientes.regime`), `codigo_municipio_ibge` (padrão 3550308), `serie_dps` (padrão `'1'`, até 5 dígitos).
- Dados do certificado: `nfse_cert_path`, `nfse_cert_titular`, `nfse_cert_cnpj`, `nfse_cert_validade` (lidos do PFX no upload).

Novas colunas em `clientes`: `codigo_municipio_ibge`, `nfse_habilitado` (bool, padrão `false`; liga o cliente como prestador de notas pedidas) e `serie_dps` (padrão `'1'`).

### 6.2 Certificado A1 do escritório (decisão do builder confirmada como proposta)

- Upload do `.pfx` e da senha pela tela **Escritório > Nota fiscal** (só quem tiver `nfse.configurar`).
- O servidor abre o PFX e valida: senha correta, CNPJ do certificado igual ao do escritório e certificado ainda válido. Título e validade são mostrados na tela.
- Armazenamento: bucket **privado** do Storage (`nfse-certificados`), com o PFX criptografado em **AES-256-GCM** usando a chave da variável de ambiente `NFSE_CHAVE_CRIPTO` (32 bytes em base64, só no servidor). A senha também fica cifrada com a mesma chave, numa coluna. O acesso ao bucket é só pela `service_role`, no servidor.
- Aviso no painel **30 dias antes** do vencimento do certificado.

### 6.3 Tabelas oficiais de códigos

- `nfse_codigos_tributacao` (código de tributação nacional `cTribNac` com 6 dígitos, descrição, item da LC 116), `nfse_codigos_nbs` (`cNBS` com 9 dígitos, descrição) e `nfse_classificacao_ibscbs` (`CST`, `cClassTrib`, descrição), carregadas por script (`scripts/importar-tabelas-nfse.ts`) a partir dos Anexos oficiais (Anexo B da lista de serviços nacional / NBS, Anexo C do IndOp IBSCBS e tabela de classificação tributária da NT 009). Tabelas só de leitura para usuários.
- O código complementar municipal (`cTribMun`, 3 dígitos) é texto livre validado pelo formato, porque cada município tem a sua tabela.
- Nos formulários, os códigos são **campos de busca** (código ou parte da descrição), não digitação livre.

### 6.4 Perfis de atividade

Tabela `perfis_atividade`:
- Titular: `cliente_id` (nulo = escritório).
- `nome` (ex.: "Serviços contábeis", "Consultoria"), `ativo`, `favorito` (bool), `padrao` (bool; no máximo 1 padrão ativo por titular, por índice único parcial; o padrão é sempre favorito).
- Serviço: `c_trib_nac`, `c_trib_mun` (opcional), `c_nbs`, `descricao_padrao` (vai para `xDescServ`; aceita marcadores `{competencia}` e `{cliente}`).
- ISS: `trib_issqn` (operação tributável, imunidade, exportação, não incidência), `tp_ret_issqn` (não retido, retido pelo tomador, retido pelo intermediário), `aliquota_iss` (numérico; opcional para Simples, conforme regra do município).
- Tributos federais: campos opcionais de retenção (PIS/COFINS/IRRF/CSLL/INSS) como no portal, desligados por padrão.
- **IBS/CBS (padrão do perfil):** `ibscbs_informar` (bool, padrão `false`), `ibscbs_cst`, `ibscbs_c_class_trib`, `ibscbs_c_ind_op`, `ibscbs_ind_final`.

Tela: nova aba **"Atividades"** no cliente e seção igual em **Escritório > Nota fiscal**: lista com estrela (favorito), selo "Padrão", ações editar/arquivar e "Novo perfil".

```
Cliente: Larissa Delmanto Arquitetura Ltda   [Simples Nacional]   NFS-e: habilitado
Perfis de atividade
 ★ Padrão  Projetos de arquitetura   cTribNac 070101 | NBS 114031000 | ISS 2%
 ★         Consultoria               cTribNac 170101 | NBS ...       | ISS 2%
           Reformas                  ...
 [+ Novo perfil]
```

### 6.5 Tomadores

Tabela `nfse_tomadores` (agenda de tomadores **por cliente prestador**, para reaproveitar nos pedidos): `cliente_id`, tipo de documento (CNPJ/CPF/sem documento/exterior; v1 só CNPJ e CPF), `documento`, `nome`, `inscricao_municipal`, endereço (com `codigo_municipio_ibge`), `email`, `telefone`. No **faturamento do escritório**, o tomador é o próprio cadastro do cliente (`clientes`), sem duplicar.

### 6.6 Notas

Tabela `nfse_notas`:
- `ambiente`, `origem` (`faturamento` | `pedido`), `prestador_cliente_id` (nulo = escritório), `tomador_cliente_id` (no faturamento) ou `tomador_id` (agenda), `perfil_atividade_id`. As cobranças ligadas ficam em `nfse_nota_cobrancas` (§6.8).
- Identificação da DPS: `serie`, `n_dps`, `id_dps` (o `Id` da DPS montado conforme o leiaute), único por (`ambiente`, prestador, `serie`, `n_dps`). A numeração vem de uma função SQL atômica `private.proximo_n_dps(prestador, ambiente, serie)` sobre a tabela `nfse_numeracao`.
- **Cópia dos valores usados** (`dados jsonb`): prestador, tomador, serviço (códigos e descrição), valores, tributos e IBS/CBS, para a nota não mudar se o cadastro mudar.
- `valor_servico` (bigint), `competencia` (data `dCompet`).
- Situação: `rascunho` → `enviando` → `autorizada` | `rejeitada` | `pendente_verificacao` (timeout ou erro de rede sem resposta) → `cancelada`.
- Retorno: `chave_acesso`, `numero_nfse`, `autorizada_em`, `erros jsonb` (código e mensagem da API), caminhos no Storage (bucket privado `nfse-documentos`) de `dps.xml`, `nfse.xml` e `danfse.pdf`.
- Tabela `nfse_eventos` (cancelamento): `nota_id`, `tipo`, `motivo` (código e texto), `situacao`, XML do pedido e do retorno.

### 6.7 Motor de emissão (`src/lib/nfse/`, só servidor)

Passos de uma emissão (Server Action → `emitirNota(notaId)`):
1. **Validar regras locais:** prestador habilitado, regra de São Paulo (§3), convênio do município (para outros municípios: `parametros_municipais/{cod}/convenio`, com cache de 7 dias em `nfse_municipios_cache`), certificado válido, perfil com códigos completos e valor > 0.
2. **Montar a DPS** (`montar-dps.ts`): função pura `(dados) → XML`, que lê a cópia `dados`. `tpAmb` vem do ambiente, `tpEmit` = 1 (prestador), `prest.regTrib.opSimpNac` vem do regime (MEI=2, Simples=3, demais=1). O grupo `IBSCBS` só entra quando `ibscbs_informar` estiver ligado na nota.
3. **Validar contra o XSD v1.01** (os arquivos `.xsd` ficam em `src/lib/nfse/xsd/`). Se falhar, a nota vira `rejeitada` com a mensagem local, sem chamar a API.
4. **Assinar** com o certificado do escritório (XMLDSig enveloped no `infDPS`, conforme o manual).
5. **Enviar** `POST /nfse` com mTLS. Antes de enviar, gravar `enviando`. Timeout de 30 s.
6. **Tratar o retorno:** sucesso → `autorizada`, grava a chave, o número e o XML da NFS-e e busca o DANFSe (se o DANFSe falhar, a nota continua autorizada e o PDF pode ser baixado depois). Rejeição → `rejeitada` com os erros da API. Timeout ou rede → `pendente_verificacao`.
7. **Nunca reenviar às cegas:** antes de qualquer reenvio de nota `enviando` ou `pendente_verificacao`, consultar `GET /dps/{id}`. Se existir NFS-e, recuperar e marcar `autorizada`; se não, reenviar com o **mesmo** `id_dps`.

Cancelamento (`nfse.cancelar`): motivo obrigatório, `POST /nfse/{chave}/eventos` com o pedido de evento assinado. Se a nota é de faturamento, a cobrança **não** muda (o financeiro segue seu próprio fluxo).

Bibliotecas: escolha do builder (sugestão: `node-forge` para ler o PFX, `xml-crypto` para XMLDSig, `undici`/`https.Agent` com `pfx` para mTLS, validação XSD com `libxmljs2` ou `xmllint-wasm`). Todas rodam no runtime **Node** (`export const runtime = "nodejs"` onde for preciso).

### 6.8 Faturamento do escritório

Na página da competência (`financeiro/[competencia]`), nova etapa **"Notas fiscais"**.

Regras (decididas pelo Victor, salvo onde marcado):
- **Valor = valor principal do boleto**, ou seja, o `total` da cobrança (já líquido do desconto de indicação, sem multa e juros). Não se lança desconto na nota.
- **Agrupamento:** **uma nota por cliente por competência** quando as cobranças vencem no **mesmo dia**. Cobranças do mesmo cliente e competência com vencimentos diferentes (por exemplo, uma parcela adicional com data própria) geram notas separadas. Por isso a ligação nota ↔ cobrança é uma tabela `nfse_nota_cobrancas` (`nota_id`, `cobranca_id`), com no máximo uma nota não cancelada por cobrança; `nfse_notas.cobranca_id` sai do modelo da §6.6.
- **Competência da nota (`dCompet`) = mês da competência da cobrança.** A 11/2026 sai com competência novembro, mesmo emitida em dezembro. *Decisão do builder:* usar o 1º dia do mês, que nunca é posterior à data de emissão.
- *Proposta (não contestada):* entram só cobranças já marcadas como **emitidas** (ou pagas depois de emitidas); `prevista`, `cancelada` e as de total 0 (`quitada_por_credito`) ficam de fora.
- *Proposta (não contestada):* uma cobrança com nota autorizada fica **travada**: `editar_cobranca`, cancelamento da cobrança e regeração da competência recusam com a mensagem "Cancele a nota fiscal antes". Exige ajuste nessas funções existentes (`0007_competencia.sql` e seguintes).
- O escritório é do **Simples Nacional** (`opSimpNac` = 3) e **não tem ISS retido**. O perfil padrão do escritório nasce com `tp_ret_issqn` = não retido.

Tela:
- Lista os grupos elegíveis (cliente + vencimento) com tomador = cliente, perfil = padrão do escritório e valor = soma dos `total` das cobranças do grupo.
- Ações: **"Emitir selecionadas"** (fila sequencial, uma por vez, com barra de progresso e resultado por linha), **"Tentar de novo as que falharam"**, ver o erro e baixar XML/PDF.
- A descrição sai do perfil (`descricao_padrao`, com `{competencia}` → "11/2026"). Os itens da cobrança (mensalidade, extras, parcela adicional) são listados no `infoCompl` ou na descrição (escolha do builder).
- Cliente sem documento ou sem endereço completo aparece como "Cadastro incompleto", com link para o cadastro (reaproveitar `domain/completude.ts`).

```
Competência 11/2026 › Notas fiscais        [HOMOLOGAÇÃO]
☑ Renato Gonçalves Anestesia Vet.   R$ 200,58   Autorizada  nº 123  [PDF][XML]
☑ Larissa Delmanto Arquitetura      R$ 200,58   Rejeitada  E0xxx: ... [ver]
☐ S1S Produções                     R$ 200,58   Cadastro incompleto  [corrigir]
[Emitir selecionadas (12)]  [Tentar de novo as que falharam]
```

### 6.9 Notas pedidas pelos clientes

Novo menu **"Notas fiscais"**, com lista filtrável (prestador, tomador, período, situação, origem, ambiente) e botão **"Nova nota"**:
1. **Prestador:** escritório ou um cliente com `nfse_habilitado`. Se o cliente for do Lucro Presumido ou Real em SP, aparece o bloqueio da §3.
2. **Atividade:** os favoritos do prestador viram atalhos, já com o padrão selecionado; "outros perfis" abre a lista completa. Trocar o perfil preenche os códigos, que podem ser ajustados só nesta nota.
3. **Tomador:** busca na agenda do cliente, ou "novo tomador" (que pode ser salvo na agenda).
4. **Serviço e valores:** competência, descrição (editável), valor, descontos, retenção de ISS e tributos federais.
5. **IBS/CBS:** chave **"Informar IBS/CBS"** (vem do perfil, desligada por padrão). Ligada, mostra CST, `cClassTrib`, indicador de operação e consumidor final, e calcula os valores conforme a NT 009.
6. **Conferir e emitir:** resumo da nota → "Emitir". Também é possível "Salvar rascunho".

### 6.10 Permissões e auditoria

Novas ações em `domain/permissoes.ts` e na tabela `permissoes`: `nfse.emitir` (administrador e colaborador), `nfse.cancelar` e `nfse.configurar` (administrador). RLS nas novas tabelas no padrão de `0002_rls.sql`. Emissão, cancelamento, troca de ambiente e upload de certificado gravam em `auditoria`.

## 7. O que fica para o builder

- Nomes finais de arquivos, componentes e funções; organização interna de `src/lib/nfse/`.
- Escolha das bibliotecas de XML, assinatura e mTLS (com teste real na homologação).
- Montagem exata do `Id` da DPS, do campo do JSON de envio e do algoritmo de assinatura, conforme o Swagger e o manual (confirmar no início).
- Cálculo dos valores de IBS/CBS conforme a NT 009 e as alíquotas de teste de 2026.
- Testes: unitários (montagem da DPS contra o XSD, regras de bloqueio, numeração), integração com a homologação usando o certificado real e e2e da tela de nova nota.

## 8. Ordem de entrega

1. ~~**Prova de viabilidade (homologação)**~~: **concluída em 01/12/2026** (ver §10).
2. **Primeira emissão real pelo CRM** (o Victor quer emitir oficialmente assim que possível). É uma fatia vertical: parâmetros fiscais do escritório e dos clientes (incluindo Anexo/faixa do Simples, §11), certificado guardado no CRM, perfis de atividade, agenda de tomadores, tela de nota avulsa (§6.9), gravação da nota com XML, chave de ambiente homologação/produção, e "marcar como cancelada no portal" para notas de clientes. As tabelas oficiais de códigos (§6.3) podem entrar depois: nesta fatia os códigos são digitados com validação de formato.
3. Faturamento em lote (§6.8).
4. IBS/CBS opcionais (chave e campos), testados na homologação.
5. Tabelas oficiais de códigos com busca (§6.3) e DANFSe (endereço oficial ou PDF gerado no CRM).

## 9. Respostas da revisão

- **Regime do escritório:** Simples Nacional, então o caso 1 (faturamento) vai pelo emissor nacional.
- **Valor e agrupamento do faturamento:** valor principal do boleto; uma nota por cliente por competência quando o vencimento é o mesmo (§6.8).
- **Competência da nota:** mês da competência da cobrança (§6.8).
- **Retenção de ISS:** nenhum serviço do escritório tem ISS retido; poucos clientes têm. A retenção fica como opção do **perfil de atividade** (`tp_ret_issqn`, padrão "não retido"), e pode ser ajustada na nota (§6.4).
- *Decisão do builder:* `escritorio` e `clientes` ganham também `reg_ap_trib_sn` (regime de apuração no Simples) e `reg_esp_trib` (regime especial, padrão "nenhum"), exigidos pela DPS de prestadores do Simples, com padrões sensatos e edição no cadastro.

## 10. Achados da homologação (01/12/2026)

Rodadas feitas na produção restrita com o certificado A1 da D.A. Soares (válido até **05/01/2027**: renovar antes de ir para produção).

**Protocolo confirmado no OpenAPI da SEFIN** (`/SefinNacional/swagger/docs/v1`):
- Base `https://sefin.producaorestrita.nfse.gov.br/SefinNacional` (o caminho com `/API/` também responde).
- Campos `dpsXmlGZipB64` / `nfseXmlGZipB64` / `pedidoRegistroEventoXmlGZipB64` / `eventoXmlGZipB64` como previsto.
- Erros: `erros` (lista) na emissão; `erro` (objeto ou lista) nas consultas e eventos.
- O servidor **recusa HTTP/2**: o cliente força HTTP/1.1.
- O XML precisa começar com `<?xml version="1.0" encoding="UTF-8"?>` (E1229).
- `GET/HEAD /dps/{id}` espera o Id **sem** o prefixo `DPS` (42 números, E2400).
- Prestador ME/EPP (`opSimpNac` = 3) informa `pTotTribSN` (% aproximado de tributos do Simples), nunca `indTotTrib` (E0712). **O cadastro do prestador precisa desse percentual** (fase 2).
- Assinatura RSA-SHA256 + C14N aceita.

**Rodada 1, nota do escritório:** autorizada (chave `35503082201496613000124000000000000126129808154006`), consultada e **cancelada** com sucesso.

**Rodada 2, nota de cliente via procuração** (prestador 37.781.049/0001-39, tomador 42.199.453/0001-39): **emissão autorizada** (chave `35503082237781049000139000000000000126124720264787`), o que confirma a viabilidade do caso 2. Porém, com o certificado do escritório:
- **consulta** `GET /nfse/{chave}` → 403 E2403 "Consulta desta NFS-e não é permitida para este usuário";
- **cancelamento** → E0813 com o CNPJ do escritório como autor (o autor tem de ser o prestador) e E0812 com o CNPJ do cliente (o autor tem de ter a mesma base do certificado).

A nota de teste do cliente continua autorizada em homologação (sem valor fiscal).

**DANFSe:** `GET {adn}/danfse/{chave}` responde 404 e `GET /SefinNacional/DANFSe` responde 501. Endereço do PDF ainda não identificado; alternativa: gerar o DANFSe no CRM a partir do XML autorizado.

**Consequências para as próximas fases** (a decidir com o Victor):
1. A nota do cliente vem completa no retorno da emissão (XML), então o CRM guarda tudo sem precisar consultar.
2. O cancelamento de notas de clientes não funciona pela API com o certificado do escritório. Caminhos: verificar se a procuração no Emissor Nacional tem permissão de cancelar; cancelar pelo portal; ou usar o certificado do cliente só para cancelar.

## 11. Decisões após a homologação (01/12/2026)

- **Certificado:** a renovação do A1 do escritório fica para janeiro/2027 (o atual vence em 05/01/2027). O CRM avisa 30 dias antes (§6.2).
- **Cancelamento de notas de clientes:** a API não permite cancelar por procuração (E0812/E0813), e o Victor aceita isso. Essas notas são canceladas **no portal**, e o CRM oferece "Marcar como cancelada no portal" (motivo e data, registrados em auditoria). As notas do escritório são canceladas pela API.
- **Consulta de notas de clientes:** não é permitida por procuração (E2403). O CRM guarda o XML devolvido na emissão.
- **Percentual de tributos do Simples (`pTotTribSN`):** é a **alíquota nominal** da faixa vigente, nunca a efetiva (FAQ oficial da NFS-e, pergunta 20.5). Escritório e clientes do Simples ME/EPP ganham `simples_anexo` (I a V) e `simples_faixa` (1 a 6). O CRM mantém a tabela de alíquotas nominais da LC 123/2006 e preenche o percentual. O valor só muda quando muda a faixa ou o Anexo. MEI e não optantes não enviam o campo (E0710/E0713).
- **Primeira emissão oficial:** o Victor fará pela tela do CRM, em produção, assim que a fatia do passo 2 (§8) estiver pronta. O ambiente padrão continua homologação, e a troca para produção é feita pelo administrador, com confirmação.

**Achado na primeira emissão em produção (01/12/2026):** a produção rejeitou com E1235 (falha de esquema). Ela ainda usa o leiaute 1.01 de 09/02/2026, **sem** `finNFSe`/`indDest` e com `xDescServ` antes de `cNBS`; a produção restrita já usa o leiaute da reforma. O CRM agora monta e valida a DPS conforme o ambiente (`LEIAUTE_POR_AMBIENTE` em `src/lib/nfse/protocolo.ts`; XSD de produção em `src/lib/nfse/xsd/producao/`). Quando a Receita levar o leiaute novo para a produção, trocar essa constante e os XSD.

**Atualização (01/12/2026):** segundo o cronograma (confirmado no SDK comunitário nfse-nacional/nfse-php), a produção passa ao leiaute 20261124 em **07/12/2026**. O CRM escolhe o leiaute pela data de emissão (`leiautePara`), sem intervenção manual. A API nacional do DANFSe foi desligada em 01/07/2026 (NT 008): o PDF terá de ser gerado pelo CRM a partir do XML.
