import { Selo, type TomSelo } from "@/components/situacao-badge";

const ROTULOS: Record<string, { rotulo: string; tom: TomSelo }> = {
  rascunho: { rotulo: "Rascunho", tom: "neutro" },
  enviando: { rotulo: "Enviando", tom: "info" },
  autorizada: { rotulo: "Autorizada", tom: "sucesso" },
  rejeitada: { rotulo: "Rejeitada", tom: "perigo" },
  pendente_verificacao: { rotulo: "Sem confirmação", tom: "alerta" },
  cancelada: { rotulo: "Cancelada", tom: "neutro" },
};

export function SeloNota({ situacao }: { situacao: string }) {
  const s = ROTULOS[situacao] ?? { rotulo: situacao, tom: "neutro" as TomSelo };
  return <Selo tom={s.tom}>{s.rotulo}</Selo>;
}
