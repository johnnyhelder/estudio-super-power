"use client";

import { useActionState, useId, type ReactNode } from "react";
import type { Estado } from "@/lib/conexoes";
import type { Resultado } from "@/app/(painel)/conexoes/acoes";

export const ESTADO: Record<Estado, { texto: string; ponto: string; texto_cor: string; anel: string }> = {
  conectado: { texto: "Conectado", ponto: "bg-ok", texto_cor: "text-ok", anel: "border-ok/40" },
  falta: { texto: "Falta conectar", ponto: "bg-aten", texto_cor: "text-aten", anel: "border-aten/40" },
  erro: { texto: "Com erro", ponto: "bg-erro", texto_cor: "text-erro", anel: "border-erro/50" },
  desligada: { texto: "Desligada", ponto: "bg-suave", texto_cor: "text-suave", anel: "border-borda" },
};


export function Aviso({ r }: { r: Resultado }) {
  if (r.erro) return <p role="alert" className="rounded-lg border border-erro/60 px-3 py-2 text-erro">{r.erro}</p>;
  if (r.msg) return <p role="status" className="rounded-lg border border-ok/50 px-3 py-2 text-ok">{r.msg}</p>;
  return null;
}

export function Externo({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-texto underline underline-offset-4">{children} ↗</a>;
}

/** Formulário de um campo secreto. O valor vai ao servidor e nunca volta. */
export function CampoSecreto({ nome, acao, rotulo, botao, seguro }: { nome: string; acao: (e: Resultado, f: FormData) => Promise<Resultado>; rotulo: string; botao: string; seguro: boolean }) {
  const [r, enviar, pendente] = useActionState<Resultado, FormData>(acao, {});
  const id = useId();
  return (
    <form action={enviar} className="space-y-3">
      <div>
        <label htmlFor={id} className="rotulo">{rotulo}</label>
        <input id={id} name={nome} type="password" autoComplete="off" spellCheck={false} required disabled={!seguro} className="campo" />
      </div>
      <Aviso r={r} />
      <button disabled={pendente || !seguro} className="botao botao-ok w-full">{pendente ? "Conferindo..." : botao}</button>
    </form>
  );
}

export function BotaoAcao({ acao, rotulo, ocupado, seguro = true, tom = "ok" }: { acao: (e: Resultado) => Promise<Resultado>; rotulo: string; ocupado: string; seguro?: boolean; tom?: "ok" | "neutro" }) {
  const [r, enviar, pendente] = useActionState<Resultado>(acao, {});
  return (
    <form action={enviar} className="space-y-3">
      <Aviso r={r} />
      <button disabled={pendente || !seguro} className={`botao w-full ${tom === "ok" ? "botao-ok" : ""}`}>{pendente ? ocupado : rotulo}</button>
    </form>
  );
}

