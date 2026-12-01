import { cn } from "@/lib/utils";

/** Faixa que mostra em que ambiente da NFS-e as notas são emitidas. */
export function FaixaAmbiente({ ambiente, className }: { ambiente: string; className?: string }) {
  const producao = ambiente === "producao";
  return (
    <div
      role="status"
      className={cn(
        "rounded-lg px-4 py-2 text-sm font-bold tracking-wide",
        producao ? "bg-green-600 text-white" : "bg-yellow-300 text-yellow-950",
        className,
      )}
    >
      {producao ? "PRODUÇÃO — notas com valor fiscal" : "HOMOLOGAÇÃO — notas de teste, sem valor fiscal"}
    </div>
  );
}
