import Link from "next/link";
import { exigirLogin } from "@/lib/auth";
import { lerFila } from "@/lib/dados";
import { avisos, type Aviso } from "@/lib/telas";
import { diaHora } from "@/lib/tempo";

export const dynamic = "force-dynamic";

const TITULO: Record<Aviso["tipo"], string> = {
  falha: "Falhou",
  atraso: "Atrasada",
  problema: "Peça com problema",
  capa: "Capa pendente",
};
const COR: Record<Aviso["tipo"], string> = {
  falha: "border-erro/50 text-erro",
  atraso: "border-aten/50 text-aten",
  problema: "border-aten/50 text-aten",
  capa: "border-aten/50 text-aten",
};
const ORDEM: Aviso["tipo"][] = ["falha", "atraso", "problema", "capa"];

export default async function Avisos() {
  await exigirLogin();
  const lista = avisos(lerFila()?.pecas ?? []).sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo));
  return (
    <section>
      <h1 className="mb-1 text-2xl font-bold">Avisos</h1>
      <p className="mb-5 text-suave">Falhas e peças que não vão sair do jeito que estão.</p>
      {lista.length === 0 ? (
        <p className="cartao p-5 text-ok">Tudo certo. Nenhum aviso agora.</p>
      ) : (
        <ul className="space-y-3">
          {lista.map((a, i) => (
            <li key={`${a.peca.id}-${a.tipo}-${i}`} className={`cartao border-l-4 p-4 ${COR[a.tipo]}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-bold">{TITULO[a.tipo]}</p>
                <p className="text-sm text-suave">{diaHora(a.peca.quando)}</p>
              </div>
              <Link href={`/peca/${encodeURIComponent(a.peca.id)}`} className="mt-1 block text-lg font-semibold text-texto underline underline-offset-4">
                {a.peca.titulo}
              </Link>
              <details className="mt-2">
                <summary className="min-h-11 py-2 text-sm text-suave underline">Ver detalhes</summary>
                <p className="whitespace-pre-wrap break-words text-sm text-texto">{a.texto}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
