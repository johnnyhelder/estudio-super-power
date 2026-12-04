"use client";

import { useEffect, useRef, useState } from "react";
import { salvarGrade } from "@/app/acoes";
import { DIAS_CURTOS, MAX_VAGAS, MODELOS, SUGESTOES, TODOS_OS_DIAS, proximaHora, validarVagas, type Vaga } from "@/lib/grade";

type Item = Vaga & { k: string };
type Aviso = { k: string | null; tom: "ok" | "erro"; texto: string };

export function EditorGrade({ inicial }: { inicial: Vaga[] }) {
  const contador = useRef(0);
  const novoK = (): string => `v${++contador.current}`;
  const [itens, setItens] = useState<Item[]>(() => inicial.map((v) => ({ ...v, k: novoK() })));
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [apagando, setApagando] = useState<string | null>(null);
  const [foco, setFoco] = useState<string | null>(null);
  const nomeAntes = useRef("");
  const fila = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!foco) return;
    const campo = document.getElementById(`nome-${foco}`) as HTMLInputElement | null;
    campo?.focus();
    campo?.select();
    setFoco(null);
  }, [foco]);

  /** Mostra a mudança na hora, confere e grava. Os envios saem em ordem, para o último valer. */
  function persistir(prox: Item[], k: string | null): void {
    setItens(prox);
    const r = validarVagas(prox.map(({ hora, rotulo, dias }) => ({ hora, rotulo, dias })));
    if ("erro" in r) {
      setAviso({ k, tom: "erro", texto: `Ainda não salvei. ${r.erro}` });
      return;
    }
    setAviso({ k, tom: "ok", texto: "Salvando..." });
    fila.current = fila.current.then(async () => {
      const res = await salvarGrade(r.vagas).catch(() => ({ erro: "Sem conexão com o painel." }));
      setAviso(res.erro ? { k, tom: "erro", texto: `Ainda não salvei. ${res.erro}` } : { k, tom: "ok", texto: "Salvo." });
    });
  }

  const mudar = (k: string, parte: Partial<Vaga>): Item[] => itens.map((i) => (i.k === k ? { ...i, ...parte } : i));

  function adicionar(nome: string): void {
    if (itens.length >= MAX_VAGAS) {
      setAviso({ k: null, tom: "erro", texto: `A grade aceita no máximo ${MAX_VAGAS} vagas. Apague uma para criar outra.` });
      return;
    }
    const k = novoK();
    const outra = nome === "Outra";
    persistir([...itens, { k, hora: proximaHora(itens.map((i) => i.hora)), rotulo: outra ? "Nova vaga" : nome, dias: TODOS_OS_DIAS }], k);
    if (outra) setFoco(k);
  }

  function alternarDia(k: string, dia: number): void {
    const atual = itens.find((i) => i.k === k);
    if (!atual) return;
    const dias = atual.dias.includes(dia) ? atual.dias.filter((d) => d !== dia) : [...atual.dias, dia].sort((a, b) => a - b);
    persistir(mudar(k, { dias }), k);
  }

  function apagar(k: string): void {
    setApagando(null);
    persistir(itens.filter((i) => i.k !== k), null);
  }

  const ordem = [...itens].sort((a, b) => a.hora.localeCompare(b.hora));
  const cheia = itens.length >= MAX_VAGAS;

  return (
    <div className="space-y-8">
      {itens.length === 0 ? (
        <section aria-labelledby="modelos">
          <h2 id="modelos" className="mb-1 text-xl font-bold">Sua grade está vazia</h2>
          <p className="mb-4 text-suave">Comece por um modelo pronto. Você ajusta tudo depois.</p>
          <div className="grid gap-3 md:grid-cols-3">
            {MODELOS.map((m) => (
              <button
                key={m.titulo}
                type="button"
                onClick={() => persistir(m.vagas.map((v) => ({ ...v, k: novoK() })), null)}
                className="cartao min-h-14 p-5 text-left transition hover:border-suave"
              >
                <span className="block text-xl font-bold">{m.titulo}</span>
                <span className="mt-2 block space-y-0.5 text-suave">
                  {m.vagas.map((v) => (
                    <span key={v.hora} className="block">
                      <span className="tabular-nums text-texto">{v.hora}</span> {v.rotulo}
                    </span>
                  ))}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section aria-labelledby="vagas">
          <h2 id="vagas" className="mb-3 text-xl font-bold">
            Suas vagas <span className="text-base font-normal text-suave">({itens.length} de {MAX_VAGAS})</span>
          </h2>
          <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {ordem.map((v) => (
              <li key={v.k} className="cartao min-w-0 space-y-4 p-4">
                <div className="grid gap-3">
                  <div className="min-w-0">
                    <label htmlFor={`hora-${v.k}`} className="rotulo">Hora</label>
                    <input
                      id={`hora-${v.k}`}
                      type="time"
                      defaultValue={v.hora}
                      onChange={(e) => {
                        // só grava quando a hora está completa
                        if (/^[0-9]{2}:[0-9]{2}$/.test(e.target.value)) persistir(mudar(v.k, { hora: e.target.value }), v.k);
                      }}
                      className="campo min-h-12 px-3 text-xl font-bold tabular-nums"
                    />
                  </div>
                  <div className="min-w-0">
                    <label htmlFor={`nome-${v.k}`} className="rotulo">Nome</label>
                    <input
                      id={`nome-${v.k}`}
                      type="text"
                      maxLength={40}
                      value={v.rotulo}
                      onFocus={() => { nomeAntes.current = v.rotulo; }}
                      onChange={(e) => setItens(mudar(v.k, { rotulo: e.target.value }))}
                      onBlur={() => { if (v.rotulo !== nomeAntes.current) persistir(itens, v.k); }}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                      className="campo min-h-12"
                    />
                  </div>
                </div>
                <fieldset className="min-w-0">
                  <legend className="rotulo">Dias</legend>
                  <div className="grid grid-cols-7 gap-1">
                    {DIAS_CURTOS.map((nome, i) => {
                      const ligado = v.dias.includes(i + 1);
                      return (
                        <button
                          key={nome}
                          type="button"
                          aria-pressed={ligado}
                          onClick={() => alternarDia(v.k, i + 1)}
                          className={`min-h-12 rounded-lg border text-sm font-semibold transition ${
                            ligado ? "border-ok bg-ok text-fundo" : "border-borda bg-painel2 text-suave hover:border-suave"
                          }`}
                        >
                          {nome}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <p
                  role="status"
                  className={`text-sm empty:hidden ${aviso?.k === v.k ? (aviso.tom === "erro" ? "text-erro" : "text-suave") : ""}`}
                >
                  {aviso?.k === v.k ? aviso.texto : ""}
                </p>
                {apagando === v.k ? (
                  <div className="grid grid-cols-2 gap-2 border-t border-borda pt-3">
                    <button type="button" onClick={() => apagar(v.k)} className="botao botao-erro min-h-12 px-2">Apagar mesmo</button>
                    <button type="button" onClick={() => setApagando(null)} className="botao min-h-12 px-2">Voltar</button>
                  </div>
                ) : (
                  <div className="border-t border-borda pt-1">
                    <button type="button" onClick={() => setApagando(v.k)} aria-label={`Apagar a vaga ${v.rotulo} das ${v.hora}`} className="min-h-12 rounded-lg px-2 text-sm font-semibold text-suave transition hover:text-erro">Apagar vaga</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="adicionar">
        <h2 id="adicionar" className="mb-1 text-xl font-bold">Adicionar vaga</h2>
        <p className="mb-3 text-suave">Toque numa ideia e a vaga já nasce pronta. Depois é só ajustar.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SUGESTOES.map((s) => (
            <button
              key={s.nome}
              type="button"
              disabled={cheia}
              onClick={() => adicionar(s.nome)}
              className="min-h-14 rounded-xl border border-borda bg-painel px-4 py-3 text-left transition hover:border-suave disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="block font-semibold">+ {s.nome}</span>
              <span className="block text-sm text-suave">{s.frase}</span>
            </button>
          ))}
        </div>
        <p role="status" className={`mt-3 min-h-6 text-sm ${aviso && aviso.k === null && aviso.tom === "erro" ? "text-erro" : "text-suave"}`}>
          {aviso && aviso.k === null ? aviso.texto : ""}
        </p>
      </section>
    </div>
  );
}
