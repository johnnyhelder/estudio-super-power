"use client";

import { useActionState, useEffect, useState } from "react";
import { entrarComCodigo, entrarComEmergencia, pedirCodigo, type EstadoCodigo, type EstadoEntrada } from "./acoes";

const ESPERA_S = 60;

function CampoCodigo({ autoFoco = true }: { autoFoco?: boolean }) {
  return (
    <input
      name="codigo" aria-label="Código de 6 dígitos" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
      placeholder="000000" required autoFocus={autoFoco} spellCheck={false}
      onInput={(e) => { e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "").slice(0, 6); }}
      className="campo text-center font-mono text-4xl font-bold tracking-[0.4em] placeholder:tracking-[0.4em] placeholder:opacity-30"
    />
  );
}

function CampoEmergencia() {
  return (
    <input
      name="codigo" aria-label="Código de emergência" inputMode="text" autoComplete="off" autoCapitalize="characters" maxLength={19}
      placeholder="XXXX-XXXX-XXXX-XXXX" required autoFocus spellCheck={false}
      onInput={(e) => {
        // só letras e números, em maiúsculas, em 4 grupos de 4 separados por hífen
        const t = e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
        e.currentTarget.value = t.replace(/(.{4})(?=.)/g, "$1-");
      }}
      className="campo text-center font-mono text-lg font-bold tracking-wider placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:opacity-30"
    />
  );
}

export function FormularioEmail() {
  const [pedido, pedir, pedindo] = useActionState<EstadoCodigo, FormData>(pedirCodigo, { etapa: "email" });
  const [entrada, entrar, entrando] = useActionState<EstadoEntrada, FormData>(entrarComCodigo, {});
  const [emergencia, entrarEmergencia, entrandoEmergencia] = useActionState<EstadoEntrada, FormData>(entrarComEmergencia, {});
  const [trocar, setTrocar] = useState(false);
  const [modoEmergencia, setModoEmergencia] = useState(false);
  const [resta, setResta] = useState(ESPERA_S);

  // cada pedido novo volta para a etapa do código e reinicia a contagem do "Enviar outro código"
  useEffect(() => {
    if (!pedido.enviadoEm) return;
    setTrocar(false);
    setResta(ESPERA_S);
    const id = setInterval(() => setResta((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [pedido.enviadoEm]);

  if (modoEmergencia) {
    return (
      <div className="space-y-5">
        <p className="text-suave">Digite o código de emergência, com 16 letras e números. Para gerar um, rode no terminal do computador onde o Estúdio está instalado <code className="break-words text-texto">python3 -m estudio painel codigo</code>.</p>
        <form action={entrarEmergencia} className="space-y-4">
          <CampoEmergencia />
          {emergencia.erro ? <p role="alert" className="text-erro">{emergencia.erro}</p> : null}
          <button disabled={entrandoEmergencia} className="botao botao-ok w-full">{entrandoEmergencia ? "Entrando..." : "Entrar"}</button>
        </form>
        <button type="button" onClick={() => setModoEmergencia(false)} className="min-h-11 w-full text-sm font-semibold text-suave hover:text-texto">Voltar</button>
      </div>
    );
  }

  if (pedido.etapa === "codigo" && !trocar) {
    return (
      <div className="space-y-5">
        <p role="status" className="text-suave">{pedido.msg}</p>
        <form action={entrar} className="space-y-4">
          <input type="hidden" name="email" value={pedido.email ?? ""} />
          <div>
            <p className="rotulo text-center">Código enviado para <span className="block break-words text-texto">{pedido.email}</span></p>
            <CampoCodigo />
            <p className="mt-3 text-center text-sm text-suave">O código só funciona no aparelho e no navegador em que foi pedido.</p>
          </div>
          {entrada.erro ? <p role="alert" className="text-erro">{entrada.erro}</p> : null}
          <button disabled={entrando} className="botao botao-ok w-full">{entrando ? "Entrando..." : "Entrar"}</button>
        </form>
        <form action={pedir}>
          <input type="hidden" name="email" value={pedido.email ?? ""} />
          <button disabled={pedindo || resta > 0} className="botao w-full">
            {pedindo ? "Enviando..." : resta > 0 ? `Enviar outro código em ${resta}s` : "Enviar outro código"}
          </button>
        </form>
        <div className="flex flex-wrap justify-between gap-x-4">
          <button type="button" onClick={() => setTrocar(true)} className="min-h-11 text-sm font-semibold text-suave hover:text-texto">Usar outro e-mail</button>
          <button type="button" onClick={() => setModoEmergencia(true)} className="min-h-11 text-sm text-suave underline underline-offset-4 hover:text-texto">Tenho um código de emergência</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-suave">Digite seu e-mail e enviamos um código de 6 dígitos para você entrar.</p>
      <form action={pedir} className="space-y-4">
        <div>
          <label htmlFor="email" className="rotulo">E-mail</label>
          <input id="email" name="email" type="email" autoComplete="email" inputMode="email" required autoFocus spellCheck={false} placeholder="voce@exemplo.com" defaultValue={pedido.email ?? ""} className="campo" />
        </div>
        <button disabled={pedindo} className="botao botao-ok w-full">{pedindo ? "Enviando..." : "Enviar código"}</button>
      </form>
      <button type="button" onClick={() => setModoEmergencia(true)} className="min-h-11 text-sm text-suave underline underline-offset-4 hover:text-texto">Tenho um código de emergência</button>
    </div>
  );
}
