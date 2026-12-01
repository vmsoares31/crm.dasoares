// Utilitários de XML e formatação (módulo puro).

/** A SEFIN exige a declaração explícita de UTF-8 (E1229). */
export const DECLARACAO_XML = '<?xml version="1.0" encoding="UTF-8"?>';

export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Elemento simples; omitido quando o valor é undefined/null/"". */
export function el(nome: string, valor: string | number | undefined | null): string {
  if (valor === undefined || valor === null || valor === "") return "";
  return `<${nome}>${esc(String(valor))}</${nome}>`;
}

/** Centavos inteiros → "200.58". */
export function decimal2(centavos: number): string {
  if (!Number.isInteger(centavos) || centavos < 0) throw new Error(`Valor inválido em centavos: ${centavos}`);
  return `${Math.floor(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;
}

/** Data/hora no fuso de Brasília (-03:00), sem milissegundos: AAAA-MM-DDThh:mm:ss-03:00. */
export function dataHoraBrasilia(d: Date): string {
  const local = new Date(d.getTime() - 3 * 3600 * 1000);
  return `${local.toISOString().slice(0, 19)}-03:00`;
}
