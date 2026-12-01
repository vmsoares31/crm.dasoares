/* Prova de viabilidade da NFS-e Nacional — SOMENTE produção restrita (homologação).
 *
 * Uso:
 *   npx tsx scripts/nfse-prova-viabilidade.ts --somente-swagger
 *   npx tsx scripts/nfse-prova-viabilidade.ts --prestador <escritorio|CNPJ> --tomador <CNPJ/CPF>
 *       --valor <centavos> --ctribnac <6 dígitos> [--ctribmun <3 dígitos>] [--ptribsn <% tributos Simples, padrão 6>] [--cnbs <9 dígitos>] [--tomador-nome <nome>]
 *       [--descricao <texto>] [--competencia AAAA-MM] [--simples 1|2|3] [--reg-ap 1|2|3]
 *       [--im <inscrição municipal do prestador>] [--numero <nDPS>] [--serie <série>] [--cancelar]
 *
 * Lê NFSE_PFX_PATH e NFSE_PFX_SENHA do .env.local. Grava os artefatos em tmp/nfse-prova/.
 * Nunca imprime a senha nem o conteúdo do certificado.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { assinarXml } from "../src/lib/nfse/assinar";
import { carregarCertificado } from "../src/lib/nfse/certificado";
import { criarClienteSefin, criarTransporteMtls, emitirComSeguranca } from "../src/lib/nfse/cliente-api";
import { montarDps } from "../src/lib/nfse/montar-dps";
import { montarPedidoCancelamento } from "../src/lib/nfse/montar-evento";
import { URLS } from "../src/lib/nfse/protocolo";
import type { Ambiente } from "../src/lib/nfse/tipos";
import { validarXsd } from "../src/lib/nfse/validar-xsd";

try {
  process.loadEnvFile(".env.local");
} catch {
  // segue com as variáveis do ambiente
}

const AMBIENTE: Ambiente = "homologacao";
const MUNICIPIO_SP = "3550308";

function args(): Map<string, string | true> {
  const m = new Map<string, string | true>();
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) continue;
    const prox = a[i + 1];
    if (prox === undefined || prox.startsWith("--")) m.set(a[i].slice(2), true);
    else {
      m.set(a[i].slice(2), prox);
      i++;
    }
  }
  return m;
}

function texto(m: Map<string, string | true>, k: string, padrao?: string): string {
  const v = m.get(k);
  if (typeof v === "string") return v;
  if (padrao !== undefined) return padrao;
  throw new Error(`Informe --${k}.`);
}

function competenciaAnterior(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}

function carimbo(): string {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

async function main() {
  const a = args();
  if (a.has("ambiente") && a.get("ambiente") !== "homologacao") {
    throw new Error("Este script só roda em homologação (produção restrita).");
  }

  const pfxPath = process.env.NFSE_PFX_PATH;
  const senha = process.env.NFSE_PFX_SENHA;
  if (!pfxPath || !senha) throw new Error("Defina NFSE_PFX_PATH e NFSE_PFX_SENHA no .env.local.");
  const cert = carregarCertificado(readFileSync(pfxPath), senha);
  console.log(`Certificado: ${cert.titular} (CNPJ ${cert.cnpj ?? "?"}) válido até ${cert.validoAte.toLocaleDateString("pt-BR")}`);

  const transporte = criarTransporteMtls(cert);
  const raiz = path.join("tmp", "nfse-prova");

  if (a.has("somente-swagger")) {
    const pasta = path.join(raiz, `${carimbo()}-swagger`);
    mkdirSync(pasta, { recursive: true });
    const base = URLS[AMBIENTE].sefin;
    const candidatos = [`${base}/docs/v1/swagger.json`, `${base}/swagger/v1/swagger.json`, `${base}/docs/swagger.json`, `${base}/docs/index.html`, `${base}/docs/index`];
    for (const url of candidatos) {
      try {
        const r = await transporte({ metodo: "GET", url, timeoutMs: 15_000 });
        const nome = url.split("/").slice(-2).join("_");
        writeFileSync(path.join(pasta, nome), r.bytes ?? Buffer.alloc(0));
        console.log(`${r.status}  ${url}`);
      } catch (e) {
        console.log(`ERRO ${url}: ${e instanceof Error ? e.message : e}`);
      }
    }
    console.log(`Arquivos em ${pasta}`);
    return;
  }

  const prestadorArg = texto(a, "prestador");
  const cnpjPrestador = prestadorArg === "escritorio" ? cert.cnpj : prestadorArg.replace(/\D/g, "");
  if (!cnpjPrestador || cnpjPrestador.length !== 14) throw new Error("CNPJ do prestador inválido (ou ausente no certificado).");
  const opSimpNac = Number(texto(a, "simples", "3")) as 1 | 2 | 3;

  const dados = {
    ambiente: AMBIENTE,
    serie: texto(a, "serie", "1"),
    numero: Number(texto(a, "numero", String(Math.floor(Date.now() / 1000)))),
    emitidaEm: new Date(),
    competencia: texto(a, "competencia", competenciaAnterior()),
    codigoMunicipioEmissor: MUNICIPIO_SP,
    prestador: {
      cnpj: cnpjPrestador,
      inscricaoMunicipal: typeof a.get("im") === "string" ? (a.get("im") as string) : undefined,
      opSimpNac,
      regApTribSN: opSimpNac === 3 ? (Number(texto(a, "reg-ap", "1")) as 1 | 2 | 3) : undefined,
      regEspTrib: 0,
    },
    tomador: { documento: texto(a, "tomador"), nome: texto(a, "tomador-nome", "TOMADOR DE TESTE") },
    servico: {
      codigoMunicipioPrestacao: MUNICIPIO_SP,
      cTribNac: texto(a, "ctribnac"),
      cTribMun: typeof a.get("ctribmun") === "string" ? (a.get("ctribmun") as string) : undefined,
      cNBS: typeof a.get("cnbs") === "string" ? (a.get("cnbs") as string) : undefined,
      descricao: texto(a, "descricao", "Nota de teste em homologação - CRM"),
    },
    valores: {
      servicoCentavos: Number(texto(a, "valor")),
      tribIssqn: 1 as const,
      tpRetIssqn: 1 as const,
      percentualTributosSN: Number(texto(a, "ptribsn", "6")),
    },
  };

  const pasta = path.join(raiz, `${carimbo()}-${prestadorArg === "escritorio" ? "escritorio" : cnpjPrestador}`);
  mkdirSync(pasta, { recursive: true });
  const resultado: Record<string, unknown> = { ambiente: AMBIENTE, prestador: cnpjPrestador, certificado: cert.cnpj };
  const salvar = () => writeFileSync(path.join(pasta, "resultado.json"), JSON.stringify(resultado, null, 2));

  const { id, xml } = montarDps(dados);
  resultado.idDps = id;
  const xsd = await validarXsd(xml, "DPS");
  if (!xsd.valido) {
    resultado.etapa = "xsd";
    resultado.erros = xsd.erros;
    salvar();
    throw new Error(`DPS inválida no XSD:\n${xsd.erros.join("\n")}`);
  }
  const assinado = assinarXml(xml, "infDPS", cert);
  writeFileSync(path.join(pasta, "dps.xml"), assinado);

  const cliente = criarClienteSefin(AMBIENTE, transporte);
  const emissao = await emitirComSeguranca(cliente, id, assinado);
  resultado.emissao = emissao.tipo === "autorizada" ? { tipo: emissao.tipo, chaveAcesso: emissao.chaveAcesso, alertas: emissao.alertas } : emissao;
  salvar();
  console.log(`Emissão: ${emissao.tipo}${emissao.tipo === "autorizada" ? `  chave ${emissao.chaveAcesso}` : ""}`);
  if (emissao.tipo === "rejeitada") for (const e of emissao.erros) console.log(`  ${e.codigo} ${e.descricao}`);
  if (emissao.tipo === "indeterminada") console.log(`  ${emissao.motivo}`);
  if (emissao.tipo !== "autorizada") return;

  const chave = emissao.chaveAcesso;
  try {
    const { nfseXml } = await cliente.consultarNfse(chave);
    writeFileSync(path.join(pasta, "nfse.xml"), nfseXml || emissao.nfseXml);
    resultado.consulta = "ok";
  } catch (e) {
    resultado.consulta = e instanceof Error ? e.message : String(e);
  }
  try {
    writeFileSync(path.join(pasta, "danfse.pdf"), await cliente.baixarDanfse(chave));
    resultado.danfse = "ok";
  } catch (e) {
    resultado.danfse = e instanceof Error ? e.message : String(e);
  }
  console.log(`Consulta: ${resultado.consulta}  DANFSe: ${resultado.danfse}`);
  salvar();

  if (a.has("cancelar")) {
    if (!cert.cnpj) throw new Error("O certificado não traz CNPJ; não é possível montar o autor do evento.");
    const pedido = montarPedidoCancelamento({
      ambiente: AMBIENTE,
      chaveAcesso: chave,
      cnpjAutor: cert.cnpj,
      emitidoEm: new Date(),
      codigoMotivo: 1,
      motivo: "Nota de teste emitida em homologação",
    });
    const pedidoXsd = await validarXsd(pedido.xml, "pedRegEvento");
    if (!pedidoXsd.valido) throw new Error(`Pedido de cancelamento inválido no XSD:\n${pedidoXsd.erros.join("\n")}`);
    const pedidoAssinado = assinarXml(pedido.xml, "infPedReg", cert);
    const ev = await cliente.registrarEvento(chave, pedidoAssinado);
    resultado.cancelamento = ev;
    if (ev.tipo === "registrado") writeFileSync(path.join(pasta, "evento.xml"), ev.eventoXml);
    console.log(`Cancelamento: ${ev.tipo}`);
    if (ev.tipo === "rejeitado") for (const e of ev.erros) console.log(`  ${e.codigo} ${e.descricao}`);
    salvar();
  }
  console.log(`Artefatos em ${pasta}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
