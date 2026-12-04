"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export type ItemMenu = { href: string; texto: string; conta?: number; tom?: "aten" | "erro"; fixo?: boolean };

function estaAtivo(atual: string, href: string): boolean {
  return href === "/" ? atual === "/" : atual.startsWith(href);
}

function Selo({ i }: { i: ItemMenu }) {
  if (!i.conta) return null;
  return <span className={`rounded-full px-2 text-sm ${i.tom === "erro" ? "bg-erro text-fundo" : "bg-aten text-fundo"}`}>{i.conta}</span>;
}

export function Menu({ itens }: { itens: ItemMenu[] }) {
  const atual = usePathname();
  const [aberto, setAberto] = useState<boolean>(false);
  useEffect(() => setAberto(false), [atual]);

  const fixos = itens.filter((i) => i.fixo);
  const outros = itens.filter((i) => !i.fixo);
  const outroAtivo = outros.some((i) => estaAtivo(atual, i.href));
  const somaOutros = outros.reduce((n, i) => n + (i.conta ?? 0), 0);
  const tomOutros = outros.some((i) => i.conta && i.tom === "erro") ? "erro" : "aten";

  return (
    <>
      {/* Telas largas: todas as telas visíveis, quebrando linha se faltar espaço */}
      <nav aria-label="Telas" className="hidden flex-wrap pb-2 sm:flex">
        {itens.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            aria-current={estaAtivo(atual, i.href) ? "page" : undefined}
            className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-base font-semibold ${
              estaAtivo(atual, i.href) ? "bg-painel2 text-texto" : "text-suave hover:text-texto"
            }`}
          >
            {i.texto}
            <Selo i={i} />
          </Link>
        ))}
      </nav>

      {/* Celular: barra fixa embaixo com as telas principais e um botão Mais */}
      <div className="sm:hidden">
        {aberto ? (
          <div className="fixed inset-0 z-20" onClick={() => setAberto(false)} aria-hidden="true" />
        ) : null}
        {aberto ? (
          <div id="mais-telas" className="fixed inset-x-3 bottom-[4.75rem] z-30 rounded-xl border border-borda bg-painel p-2 shadow-2xl">
            <p className="px-3 pb-1 pt-2 text-sm font-semibold text-suave">Outras telas</p>
            {outros.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                aria-current={estaAtivo(atual, i.href) ? "page" : undefined}
                className={`flex min-h-12 items-center justify-between gap-2 rounded-lg px-3 text-base font-semibold ${
                  estaAtivo(atual, i.href) ? "bg-painel2 text-texto" : "text-texto hover:bg-painel2"
                }`}
              >
                {i.texto}
                <Selo i={i} />
              </Link>
            ))}
          </div>
        ) : null}
        <nav
          aria-label="Telas principais"
          className="fixed inset-x-0 bottom-0 z-30 grid border-t border-borda bg-fundo/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
          style={{ gridTemplateColumns: `repeat(${fixos.length + 1}, minmax(0, 1fr))` }}
        >
          {fixos.map((i) => {
            const ativo = estaAtivo(atual, i.href);
            return (
              <Link
                key={i.href}
                href={i.href}
                aria-current={ativo ? "page" : undefined}
                className={`relative flex min-h-16 flex-col items-center justify-center gap-0.5 px-0.5 text-xs font-semibold ${
                  ativo ? "text-texto" : "text-suave"
                }`}
              >
                {ativo ? <span className="absolute inset-x-4 top-0 h-0.5 rounded-b bg-texto" /> : null}
                <span className="truncate">{i.texto}</span>
                {i.conta ? (
                  <span className={`absolute right-2 top-1.5 min-w-5 rounded-full px-1.5 text-center text-xs ${i.tom === "erro" ? "bg-erro text-fundo" : "bg-aten text-fundo"}`}>{i.conta}</span>
                ) : null}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setAberto((v) => !v)}
            aria-expanded={aberto}
            aria-controls="mais-telas"
            className={`relative flex min-h-16 flex-col items-center justify-center gap-0.5 px-0.5 text-xs font-semibold ${
              aberto || outroAtivo ? "text-texto" : "text-suave"
            }`}
          >
            {outroAtivo ? <span className="absolute inset-x-4 top-0 h-0.5 rounded-b bg-texto" /> : null}
            <span>Mais</span>
            {somaOutros ? (
              <span className={`absolute right-2 top-1.5 min-w-5 rounded-full px-1.5 text-center text-xs ${tomOutros === "erro" ? "bg-erro text-fundo" : "bg-aten text-fundo"}`}>{somaOutros}</span>
            ) : null}
          </button>
        </nav>
      </div>
    </>
  );
}
