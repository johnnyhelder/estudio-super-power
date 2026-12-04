"use client";

import { useActionState } from "react";
import { entrar, type EstadoLogin } from "../acoes";

export function Formulario() {
  const [estado, acao, pendente] = useActionState<EstadoLogin, FormData>(entrar, {});
  return (
    <form action={acao} className="space-y-4">
      <div>
        <label htmlFor="senha" className="rotulo">Senha</label>
        <input id="senha" name="senha" type="password" autoComplete="current-password" required autoFocus className="campo" />
      </div>
      {estado.erro ? <p role="alert" className="text-erro">{estado.erro}</p> : null}
      <button disabled={pendente} className="botao botao-ok w-full">{pendente ? "Entrando..." : "Entrar"}</button>
    </form>
  );
}
