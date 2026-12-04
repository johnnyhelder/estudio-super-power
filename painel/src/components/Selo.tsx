import type { Situacao } from "@/lib/dados";

type Tom = "ok" | "aten" | "erro" | "neutro";

const SITUACAO: Record<Situacao, { texto: string; tom: Tom }> = {
  aguarda: { texto: "Aguardando seu ok", tom: "aten" },
  aprovada: { texto: "Aprovada", tom: "ok" },
  atrasada: { texto: "Atrasada", tom: "aten" },
  publicando: { texto: "Publicando agora", tom: "neutro" },
  publicada: { texto: "Publicada", tom: "ok" },
  falhou: { texto: "Falhou", tom: "erro" },
  reprovada: { texto: "Reprovada", tom: "neutro" },
  sistema: { texto: "Sistema", tom: "neutro" },
};

const CLASSE: Record<Tom, string> = {
  ok: "border-ok/50 text-ok",
  aten: "border-aten/50 text-aten",
  erro: "border-erro/50 text-erro",
  neutro: "border-borda text-suave",
};

export function tomDaSituacao(s: Situacao): Tom { return SITUACAO[s]?.tom ?? "neutro"; }

export function Selo({ texto, tom }: { texto: string; tom: Tom }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-0.5 text-sm font-semibold ${CLASSE[tom]}`}>
      <span aria-hidden className="size-2 rounded-full bg-current" />
      {texto}
    </span>
  );
}

export function SeloSituacao({ situacao }: { situacao: Situacao }) {
  const s = SITUACAO[situacao] ?? { texto: situacao, tom: "neutro" as Tom };
  return <Selo texto={s.texto} tom={s.tom} />;
}
