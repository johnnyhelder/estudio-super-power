"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type ItemMenu = { href: string; texto: string; conta?: number; tom?: "aten" | "erro" };

export function Menu({ itens }: { itens: ItemMenu[] }) {
  const atual = usePathname();
  return (
    <nav aria-label="Telas" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      {itens.map((i) => {
        const ativo = i.href === "/" ? atual === "/" : atual.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={ativo ? "page" : undefined}
            className={`flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-4 text-base font-semibold ${
              ativo ? "bg-painel2 text-texto" : "text-suave hover:text-texto"
            }`}
          >
            {i.texto}
            {i.conta ? (
              <span className={`rounded-full px-2 text-sm ${i.tom === "erro" ? "bg-erro text-fundo" : "bg-aten text-fundo"}`}>{i.conta}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
