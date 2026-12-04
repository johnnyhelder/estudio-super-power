import type { Peca } from "@/lib/dados";

const REDES: Record<string, string> = { instagram: "Instagram", youtube: "YouTube" };

/** Links dos posts. Só vira link o que é um endereço de verdade (em ensaio o motor grava um texto). */
export function LinksPost({ peca }: { peca: Peca }) {
  const itens = Object.entries(peca.resultados).filter(([k]) => REDES[k]);
  if (!itens.length) return null;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-base">
      {itens.map(([rede, valor]) => (
        <li key={rede}>
          {/^https?:\/\//.test(valor) ? (
            <a href={valor} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">
              Abrir no {REDES[rede]}
            </a>
          ) : (
            <span className="text-suave">{REDES[rede]}: {valor}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
