import type { Modo } from "@/lib/dados";

const TEXTOS: Record<Modo, { rotulo: string; ajuda: string; classe: string }> = {
  ao_vivo: { rotulo: "Ao vivo", ajuda: "o que for aprovado é publicado", classe: "border-ok/60 text-ok" },
  ensaio: { rotulo: "Ensaio", ajuda: "nada é publicado de verdade", classe: "border-borda text-suave" },
  parado: { rotulo: "Parado", ajuda: "tudo está travado", classe: "border-erro/60 text-erro" },
};

/** Só leitura. Quem muda o modo é o terminal, nunca esta tela. */
export function ModoAtual({ modo }: { modo: Modo }) {
  const t = TEXTOS[modo];
  return (
    <p className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold ${t.classe}`} title="Só leitura">
      <span aria-hidden className="size-2 rounded-full bg-current" />
      {t.rotulo}
      <span className="hidden font-normal text-suave sm:inline">· {t.ajuda}</span>
    </p>
  );
}
