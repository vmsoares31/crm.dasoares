// Validação contra os XSD oficiais (xmllint em WebAssembly). Módulo puro.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { validateXML } from "xmllint-wasm";

import { leiautePara, type Leiaute } from "./protocolo";
import type { Ambiente } from "./tipos";

const PRINCIPAL = { DPS: "DPS_v1.01.xsd", pedRegEvento: "pedRegEvento_v1.01.xsd" } as const;

/** Pasta dos XSD de cada leiaute; NFSE_XSD_DIR permite apontar outra raiz no container. */
function pastaXsd(leiaute: Leiaute): string {
  const raiz = process.env.NFSE_XSD_DIR ?? path.join(process.cwd(), "src", "lib", "nfse", "xsd");
  return leiaute === "rtc" ? raiz : path.join(raiz, "producao");
}

/** Padrões XSD já são ancorados; "^...$" no esquema de produção viraria texto literal no xmllint. */
function semAncoras(xsd: string): string {
  return xsd.replace(/<xs:pattern value="\^([^"]*)\$"/g, '<xs:pattern value="$1"');
}

const cache = new Map<Leiaute, { fileName: string; contents: string }[]>();
function arquivos(leiaute: Leiaute) {
  if (!cache.has(leiaute)) {
    const pasta = pastaXsd(leiaute);
    cache.set(
      leiaute,
      readdirSync(pasta)
        .filter((f) => f.endsWith(".xsd"))
        .map((f) => ({ fileName: f, contents: semAncoras(readFileSync(path.join(pasta, f), "utf8")) })),
    );
  }
  return cache.get(leiaute)!;
}

export async function validarXsd(
  xml: string,
  esquema: keyof typeof PRINCIPAL,
  ambiente: Ambiente = "homologacao",
  /** Data de emissão: define o leiaute vigente em produção. */
  data: Date = new Date(),
): Promise<{ valido: true } | { valido: false; erros: string[] }> {
  const leiaute = leiautePara(ambiente, data);
  const todos = arquivos(leiaute);
  const principal = todos.find((f) => f.fileName === PRINCIPAL[esquema]);
  if (!principal) throw new Error(`XSD ${PRINCIPAL[esquema]} não encontrado em ${pastaXsd(leiaute)}.`);
  const r = await validateXML({
    xml: { fileName: "documento.xml", contents: xml },
    schema: principal,
    preload: todos.filter((f) => f !== principal),
  });
  return r.valid ? { valido: true } : { valido: false, erros: r.errors.map((e) => e.message ?? e.rawMessage) };
}
