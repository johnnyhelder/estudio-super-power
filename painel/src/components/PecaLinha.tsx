import Link from "next/link";
import type { Peca } from "@/lib/dados";
import { diaHora } from "@/lib/tempo";
import { SeloSituacao } from "./Selo";

export function PecaLinha({ peca, mostrarDia = true }: { peca: Peca; mostrarDia?: boolean }) {
  const hora = diaHora(peca.quando);
  const aviso = peca.situacao === "falhou" ? Object.values(peca.falhas)[0] : peca.problemas[0];
  const ehProblema = peca.situacao !== "publicada" && peca.situacao !== "reprovada" && peca.situacao !== "sistema";
  return (
    <Link
      href={`/peca/${encodeURIComponent(peca.id)}`}
      className="cartao block p-4 transition hover:border-suave"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{peca.titulo}</p>
          <p className="text-sm text-suave">
            {mostrarDia ? hora : hora.split(", ").pop()} · {peca.tipo === "carrossel" ? "Carrossel" : "Vídeo"}
            {peca.camada ? ` · ${peca.camada}` : ""}
          </p>
        </div>
        <SeloSituacao situacao={peca.situacao} />
      </div>
      {ehProblema && aviso ? (
        <p className="mt-2 line-clamp-2 text-sm text-aten">{peca.situacao === "falhou" ? "Falha: " : "Falta: "}{aviso}</p>
      ) : null}
    </Link>
  );
}
