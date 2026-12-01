// Validação contra os XSD oficiais (xmllint em WebAssembly). Módulo puro.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { validateXML } from "xmllint-wasm";

const PRINCIPAL = { DPS: "DPS_v1.01.xsd", pedRegEvento: "pedRegEvento_v1.01.xsd" } as const;

/** Pasta dos XSD; NFSE_XSD_DIR permite apontar outra no container. */
function pastaXsd(): string {
  return process.env.NFSE_XSD_DIR ?? path.join(process.cwd(), "src", "lib", "nfse", "xsd");
}

let cache: { fileName: string; contents: string }[] | undefined;
function arquivos() {
  cache ??= readdirSync(pastaXsd())
    .filter((f) => f.endsWith(".xsd"))
    .map((f) => ({ fileName: f, contents: readFileSync(path.join(pastaXsd(), f), "utf8") }));
  return cache;
}

export async function validarXsd(
  xml: string,
  esquema: keyof typeof PRINCIPAL,
): Promise<{ valido: true } | { valido: false; erros: string[] }> {
  const todos = arquivos();
  const principal = todos.find((f) => f.fileName === PRINCIPAL[esquema]);
  if (!principal) throw new Error(`XSD ${PRINCIPAL[esquema]} não encontrado em ${pastaXsd()}.`);
  const r = await validateXML({
    xml: { fileName: "documento.xml", contents: xml },
    schema: principal,
    preload: todos.filter((f) => f !== principal),
  });
  return r.valid ? { valido: true } : { valido: false, erros: r.errors.map((e) => e.message ?? e.rawMessage) };
}
