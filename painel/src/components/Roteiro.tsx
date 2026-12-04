"use client";

import { useState, type ReactNode } from "react";

export type Passo = { titulo: string; corpo: ReactNode };

/** Passo a passo com um passo por vez. A barra mostra onde você está, "Já fiz, próximo" avança. */
export function Roteiro({ passos, inicio = 0 }: { passos: Passo[]; inicio?: number }) {
  const [n, setN] = useState(Math.min(inicio, passos.length - 1));
  const passo = passos[n];
  const ultimo = n === passos.length - 1;
  return (
    <div>
      <div className="mb-4 flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={passos.length} aria-valuenow={n + 1} aria-label="Passo a passo">
        {passos.map((p, i) => (
          <span key={p.titulo} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= n ? "bg-ok" : "bg-borda"}`} />
        ))}
      </div>
      <p className="text-sm font-semibold uppercase tracking-wide text-suave">Passo {n + 1} de {passos.length}</p>
      <h3 className="mb-3 mt-1 text-xl font-bold leading-snug">{passo.titulo}</h3>
      <div className="space-y-3 text-base leading-relaxed text-suave [&_strong]:font-semibold [&_strong]:text-texto">{passo.corpo}</div>
      <div className="mt-6 grid grid-cols-[auto_1fr] gap-3">
        <button type="button" onClick={() => setN(n - 1)} disabled={n === 0} className="botao px-5">Voltar</button>
        {ultimo ? (
          <span />
        ) : (
          <button type="button" onClick={() => setN(n + 1)} className="botao botao-ok">Já fiz, próximo</button>
        )}
      </div>
    </div>
  );
}
