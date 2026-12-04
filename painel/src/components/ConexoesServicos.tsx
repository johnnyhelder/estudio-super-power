"use client";

import { useActionState, useId, useState, type ReactNode } from "react";
import { conectarServico, removerGpu, removerServico, salvarGpu, testarConexaoGpu, voltarAUsar, type Resultado } from "@/app/(painel)/conexoes/acoesServicos";
import type { Servico } from "@/lib/catalogo";
import type { CartaoGpu, CartaoServico } from "@/lib/conexoes";
import { Aviso, BotaoAcao, ESTADO, Externo } from "./ConexoesBase";
import { Roteiro, type Passo } from "./Roteiro";

const ICONE_FOTO = <path fillRule="evenodd" d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm3 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM5 17l4.5-5 3 3.2L15 13l4 4H5Z" />;

const MARCA: Record<string, { fundo: string; icone: ReactNode }> = {
  pexels: { fundo: "bg-gradient-to-br from-teal-400 to-emerald-600", icone: ICONE_FOTO },
  pixabay: { fundo: "bg-gradient-to-br from-lime-400 to-green-600", icone: ICONE_FOTO },
  unsplash: { fundo: "bg-gradient-to-br from-zinc-500 to-zinc-800", icone: ICONE_FOTO },
  firecrawl: { fundo: "bg-gradient-to-br from-orange-400 to-red-600", icone: <path d="M12 2c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9Z" /> },
  elevenlabs: { fundo: "bg-gradient-to-br from-violet-400 to-indigo-600", icone: <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm-6 8a6 6 0 0 0 12 0h-2a4 4 0 0 1-8 0H6Zm5 6.9V21h2v-3.1h-2Z" /> },
  heygen: { fundo: "bg-gradient-to-br from-pink-400 to-rose-600", icone: <path d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-7 15a7 7 0 0 1 14 0v1H5v-1Z" /> },
  gpu: { fundo: "bg-gradient-to-br from-slate-400 to-slate-700", icone: <path fillRule="evenodd" d="M8 3h2v2h4V3h2v2h2a1 1 0 0 1 1 1v2h2v2h-2v4h2v2h-2v2a1 1 0 0 1-1 1h-2v2h-2v-2h-4v2H8v-2H6a1 1 0 0 1-1-1v-2H3v-2h2v-4H3V8h2V6a1 1 0 0 1 1-1h2V3Zm1 5v8h6V8H9Z" /> },
};

function Moldura({ id, nome, estado, marca, children, aberto, alternar, acao, painel }: {
  id: string; nome: string; estado: "conectado" | "falta" | "erro"; marca: string; children: ReactNode;
  aberto: boolean; alternar: () => void; acao: string; painel: ReactNode;
}) {
  const st = ESTADO[estado];
  const m = MARCA[marca];
  const corpo = useId();
  return (
    <article className={`cartao overflow-hidden border bg-gradient-to-br from-painel2/60 to-painel ${st.anel}`} data-cartao={id}>
      <div className="p-4">
        <div className="flex items-start gap-4">
          <span className={`flex size-14 shrink-0 items-center justify-center rounded-2xl text-white shadow-lg ${m.fundo}`} aria-hidden="true">
            <svg viewBox="0 0 24 24" className="size-7" fill="currentColor">{m.icone}</svg>
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold leading-tight">{nome}</h2>
            <p className={`mt-1 flex items-center gap-2 text-sm font-semibold ${st.texto_cor}`}>
              <span className={`size-2.5 rounded-full ${st.ponto}`} aria-hidden="true" />{st.texto}
            </p>
          </div>
        </div>
        <div className="mt-3 space-y-2 break-words">{children}</div>
        <button type="button" onClick={alternar} aria-expanded={aberto} aria-controls={corpo} className={`botao mt-4 w-full ${estado === "conectado" ? "" : "botao-ok"}`}>
          {aberto ? "Fechar" : acao}
        </button>
      </div>
      {aberto ? <div id={corpo} className="border-t border-borda bg-fundo/40 p-4">{painel}</div> : null}
    </article>
  );
}

// ---------------------------------------------------------------- serviços com chave

export function CartaoDoServico({ c, s, seguro, aberto, alternar }: { c: CartaoServico; s: Servico; seguro: boolean; aberto: boolean; alternar: () => void }) {
  const acao = c.estado === "conectado" ? "Ver detalhes" : c.estado === "erro" ? "Corrigir" : "Conectar";
  return (
    <Moldura id={s.id} nome={s.nome} estado={c.estado} marca={s.id} aberto={aberto} alternar={alternar} acao={acao}
      painel={<DetalheServico c={c} s={s} seguro={seguro} />}>
      {c.estado !== "falta" ? <p className={c.estado === "erro" ? "text-erro" : "text-lg font-semibold"}>{c.resumo}</p> : null}
      <p className="text-sm text-suave">{s.hoje}</p>
      {c.ambiente.length ? (
        <p role="status" className="rounded-lg border border-aten/60 px-3 py-2 text-sm text-aten">
          {c.ambiente.join(" e ")} está definida no ambiente do painel. O valor do ambiente vale mais que o salvo aqui. Para usar o que você cola nesta tela, tire a variável do ambiente e reinicie o painel.
        </p>
      ) : null}
    </Moldura>
  );
}

function FormChave({ s, seguro, rotulo, botao }: { s: Servico; seguro: boolean; rotulo: string; botao: string }) {
  const [r, enviar, pendente] = useActionState<Resultado, FormData>(conectarServico, {});
  const id = useId();
  return (
    <form action={enviar} className="space-y-3">
      <input type="hidden" name="servico" value={s.id} />
      <div>
        <label htmlFor={id} className="rotulo">{rotulo}</label>
        <input id={id} name="chave" type="password" autoComplete="off" spellCheck={false} required disabled={!seguro} className="campo" />
      </div>
      <Aviso r={r} />
      <button disabled={pendente || !seguro} className="botao botao-ok w-full">{pendente ? `Conferindo no ${s.nome}...` : botao}</button>
    </form>
  );
}

function DetalheServico({ c, s, seguro }: { c: CartaoServico; s: Servico; seguro: boolean }) {
  if (c.configurado) {
    return (
      <div className="space-y-5">
        <p>A chave está guardada neste computador e nunca aparece na tela. {s.funcao === "hoje" ? "Use a tela Imagens para buscar fotos." : "A função deste serviço chega numa próxima versão."}</p>
        <FormChave s={s} seguro={seguro} rotulo="Trocar a chave" botao="Testar e trocar" />
        <Remover chamar={removerServico} campos={{ servico: s.id }} texto={`Se você remover, o Estúdio apaga a variável ${c.variavel} do arquivo de segredos. Se outro programa usa essa mesma variável, ele também perde a chave. A conta no ${s.nome} continua existindo.`} rotulo="Remover a chave" />
      </div>
    );
  }
  const passos: Passo[] = [
    { titulo: `Crie sua conta no ${s.nome}`, corpo: (<>
      <p>{s.comoCriar}</p>
      <p><Externo href={s.criarConta}>Abrir o {s.nome}</Externo></p>
      <p className="text-sm">{s.gratis}</p></>) },
    { titulo: "Pegue a chave", corpo: (<>
      <p>{s.comoPegar}</p>
      <p><Externo href={s.paginaChave}>Abrir a página da chave</Externo></p>
      <p className="text-sm">A chave funciona como uma senha. Não mostre a ninguém.</p></>) },
    { titulo: "Cole a chave aqui", corpo: (<>
      <p>O Estúdio confere com o {s.nome} antes de guardar. Se a chave estiver errada, nada é salvo.</p>
      <FormChave s={s} seguro={seguro} rotulo={`Chave do ${s.nome}`} botao="Testar e salvar" /></>) },
  ];
  return <Roteiro passos={passos} />;
}

/** Botão com confirmação em dois toques. O formulário leva campos escondidos e confirmar=sim. */
function Remover({ chamar, campos, texto, rotulo }: { chamar: (e: Resultado, f: FormData) => Promise<Resultado>; campos: Record<string, string>; texto: string; rotulo: string }) {
  const [r, enviar, pendente] = useActionState<Resultado, FormData>(chamar, {});
  const [confirmando, setConfirmando] = useState(false);
  return (
    <div className="border-t border-borda pt-3">
      {!confirmando ? (
        <button type="button" onClick={() => setConfirmando(true)} className="min-h-11 text-sm font-semibold text-suave hover:text-erro">{rotulo}</button>
      ) : (
        <form action={enviar} className="space-y-3 rounded-xl border border-erro/50 p-3" data-confirmar-remover>
          <p className="text-sm">{texto}</p>
          {Object.entries(campos).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input type="hidden" name="confirmar" value="sim" />
          <Aviso r={r} />
          <div className="flex flex-wrap gap-3">
            <button disabled={pendente} className="botao min-h-11 border-erro/60 text-erro">{pendente ? "Removendo..." : "Sim, remover"}</button>
            <button type="button" onClick={() => setConfirmando(false)} className="botao min-h-11">Cancelar</button>
          </div>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- máquina com GPU

export function CartaoDaGpu({ c, aberto, alternar }: { c: CartaoGpu; aberto: boolean; alternar: () => void }) {
  const acao = c.estado === "conectado" ? "Ver detalhes" : c.estado === "erro" ? "Corrigir" : "Conectar";
  return (
    <Moldura id="gpu" nome="Máquina com GPU" estado={c.estado} marca="gpu" aberto={aberto} alternar={alternar} acao={acao} painel={<DetalheGpu c={c} />}>
      {c.estado !== "falta" || c.configurado ? <p className={c.estado === "erro" ? "text-erro" : "text-lg font-semibold"}>{c.resumo}</p> : null}
      <p className="text-sm text-suave">Um computador com placa NVIDIA, ligado por ssh. A edição de vídeo pela placa chega numa próxima versão. Por enquanto o Estúdio só guarda a conexão e testa a placa.</p>
    </Moldura>
  );
}

function FormGpu({ c }: { c: CartaoGpu }) {
  const [r, enviar, pendente] = useActionState<Resultado, FormData>(salvarGpu, {});
  const id = useId();
  return (
    <form action={enviar} className="space-y-3">
      <div>
        <label htmlFor={`${id}h`} className="rotulo">Como entrar por ssh</label>
        <input id={`${id}h`} name="host" defaultValue={c.host} placeholder="maquina-gpu ou usuario@192.168.0.20" required autoComplete="off" spellCheck={false} maxLength={140} className="campo" />
        <p className="mt-1 text-sm text-suave">Um apelido do arquivo de configuração do ssh, ou usuario@endereco. Sem espaços.</p>
      </div>
      <div>
        <label htmlFor={`${id}s`} className="rotulo">Sistema da máquina</label>
        <select id={`${id}s`} name="sistema" defaultValue={c.sistema} className="campo">
          <option value="windows">Windows</option>
          <option value="linux">Linux</option>
        </select>
      </div>
      <div>
        <label htmlFor={`${id}p`} className="rotulo">Pasta de trabalho (opcional)</label>
        <input id={`${id}p`} name="pasta" defaultValue={c.pasta} placeholder="C:/Estudio ou /home/usuario/estudio" autoComplete="off" spellCheck={false} maxLength={200} className="campo" />
      </div>
      <Aviso r={r} />
      <button disabled={pendente} className="botao botao-ok w-full">{pendente ? "Salvando..." : "Salvar"}</button>
    </form>
  );
}

function DetalheGpu({ c }: { c: CartaoGpu }) {
  if (c.configurado) {
    return (
      <div className="space-y-5">
        <BotaoAcao acao={testarConexaoGpu} rotulo="Testar conexão" ocupado="Testando, pode levar até 20 segundos..." />
        <p className="text-sm">O teste entra por ssh sem pedir senha, lê o nome e a temperatura da placa e confere se o ffmpeg de lá usa o NVENC.</p>
        <details className="rounded-xl border border-borda p-3">
          <summary className="min-h-11 py-2 font-semibold">Mudar o endereço</summary>
          <div className="mt-3"><FormGpu c={c} /></div>
        </details>
        <Remover chamar={removerGpu} campos={{}} texto="Se você remover, o Estúdio esquece o endereço desta máquina. Nada é apagado nela." rotulo="Remover a máquina" />
      </div>
    );
  }
  const passos: Passo[] = [
    { titulo: "Prepare o outro computador", corpo: (<>
      <p>Ele precisa ter uma placa <strong>NVIDIA</strong> com o driver instalado, o <strong>ffmpeg</strong> completo e um servidor <strong>ssh</strong> ligado. Funciona com Windows ou Linux.</p>
      <p className="text-sm">Se você não tem um computador assim, pule esta conexão. Ela é opcional.</p></>) },
    { titulo: "Crie a chave de acesso", corpo: (<>
      <p>O Estúdio entra por ssh sem pedir senha, usando uma chave. O guia <strong>docs/GPU-SSH.md</strong>, que vem com o Estúdio, mostra cada comando para Windows e para Linux.</p>
      <p className="text-sm">Quando conseguir entrar pelo terminal sem digitar senha, volte aqui.</p></>) },
    { titulo: "Diga como entrar e teste", corpo: (<><FormGpu c={c} /></>) },
  ];
  return <Roteiro passos={passos} />;
}

// ---------------------------------------------------------------- o que a pessoa marcou "Não vou usar"

export function Recolhidos({ itens }: { itens: { id: string; nome: string }[] }) {
  if (!itens.length) return null;
  return (
    <details className="cartao p-4" data-recolhidos>
      <summary className="flex min-h-11 items-center justify-between gap-3 font-semibold">
        <span>Que você não vai usar ({itens.length})</span><span aria-hidden="true" className="text-suave">▾</span>
      </summary>
      <ul className="mt-3 divide-y divide-borda">
        {itens.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0 break-words text-suave">{i.nome}</span>
            <form action={voltarAUsar}>
              <input type="hidden" name="id" value={i.id} />
              <button className="botao min-h-11 px-4 text-sm">Voltar a usar</button>
            </form>
          </li>
        ))}
      </ul>
    </details>
  );
}
