"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { apagarImagem, buscarImagens, salvarImagem, type Busca, type Resultado } from "@/app/(painel)/imagens/acoes";
import type { FotoPublica } from "@/lib/imagens";

export function BotaoSalvar({ banco, id }: { banco: string; id: string }) {
  const [r, enviar, pendente] = useActionState<Resultado, FormData>(salvarImagem, {});
  return (
    <form action={enviar} className="space-y-2">
      <input type="hidden" name="banco" value={banco} />
      <input type="hidden" name="id" value={id} />
      <button disabled={pendente || !!r.ok} className={`botao min-h-11 w-full text-sm ${r.ok ? "" : "botao-ok"}`}>{pendente ? "Salvando..." : r.ok ? "Salva ✓" : "Salvar"}</button>
      {r.erro ? <p role="alert" className="text-sm text-erro">{r.erro}</p> : null}
      {r.msg ? <p role="status" className="text-sm text-ok">{r.msg}</p> : null}
    </form>
  );
}

export function CopiarCredito({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setCopiado(true);
          setTimeout(() => setCopiado(false), 2000);
        } catch {
          setCopiado(false);
        }
      }}
      className="botao min-h-11 w-full text-sm"
    >
      {copiado ? "Copiado ✓" : "Copiar crédito"}
    </button>
  );
}

/** Formulário de busca (envio por POST) e a grade de resultados. O que veio do cache ao abrir a página já aparece. */
export function BuscaImagens({ inicial, ligados, faltam }: { inicial: Busca; ligados: string[]; faltam: { id: string; nome: string }[] }) {
  const [r, enviar, pendente] = useActionState<Busca, FormData>(buscarImagens, inicial);
  return (
    <>
      <form action={enviar} className="flex flex-col gap-3 sm:flex-row" role="search">
        <label htmlFor="busca" className="sr-only">O que você procura</label>
        <input id="busca" name="q" type="search" defaultValue={r.q} maxLength={100} placeholder="Por exemplo, café da manhã" autoComplete="off" className="campo flex-1" />
        <button disabled={pendente} className="botao botao-ok sm:w-40">{pendente ? "Buscando..." : "Buscar"}</button>
      </form>
      <p className="-mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-suave">
        <span>Buscando em {ligados.join(", ")}.</span>
        {faltam.map((b) => (
          <Link key={b.id} href={`/conexoes?abrir=${b.id}`} className="inline-flex min-h-11 items-center font-semibold text-texto underline underline-offset-4">Conectar o {b.nome}</Link>
        ))}
      </p>

      {r.erros.map((e) => <p key={e} role="alert" className="rounded-xl border border-erro/60 px-4 py-3 text-erro">{e}</p>)}

      {r.buscou && r.q && !r.fotos.length && !r.erros.length ? (
        <p className="cartao p-5 text-suave">Nenhuma foto para &ldquo;{r.q}&rdquo;. Tente uma palavra mais simples ou em outro idioma.</p>
      ) : null}

      {r.fotos.length ? <Resultados fotos={r.fotos} /> : null}
    </>
  );
}

function Resultados({ fotos }: { fotos: FotoPublica[] }) {
  return (
    <ul className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-4" data-resultados>
      {fotos.map((f) => (
        <li key={`${f.banco}-${f.id}`} className="cartao flex flex-col overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={f.miniatura} alt={f.descricao || `Foto de ${f.autor}`} loading="lazy" decoding="async" className="aspect-[4/3] w-full bg-painel2 object-cover" />
          <div className="flex flex-1 flex-col gap-3 p-3">
            <div className="min-w-0 text-sm">
              <a href={f.autorUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center truncate font-semibold underline underline-offset-4">{f.autor}</a>
              <span className="text-suave">no {f.bancoNome}</span>
            </div>
            <div className="mt-auto"><BotaoSalvar banco={f.banco} id={f.id} /></div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Apagar com confirmação em dois toques. */
export function BotaoApagar({ nome }: { nome: string }) {
  const [r, enviar, pendente] = useActionState<Resultado, FormData>(apagarImagem, {});
  const [confirmando, setConfirmando] = useState(false);
  if (!confirmando) return <button type="button" onClick={() => setConfirmando(true)} className="botao min-h-11 w-full text-sm text-suave hover:text-erro">Apagar</button>;
  return (
    <form action={enviar} className="space-y-2 rounded-xl border border-erro/50 p-2" data-confirmar-apagar>
      <input type="hidden" name="nome" value={nome} />
      <p className="text-sm">Apagar esta foto e o crédito dela? Isso não dá para desfazer.</p>
      {r.erro ? <p role="alert" className="text-sm text-erro">{r.erro}</p> : null}
      <div className="flex gap-2">
        <button disabled={pendente} className="botao min-h-11 flex-1 border-erro/60 text-sm text-erro">{pendente ? "Apagando..." : "Sim, apagar"}</button>
        <button type="button" onClick={() => setConfirmando(false)} className="botao min-h-11 flex-1 text-sm">Cancelar</button>
      </div>
    </form>
  );
}
