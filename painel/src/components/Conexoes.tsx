"use client";

import { useActionState, useEffect, useId, useState, type ReactNode } from "react";
import {
  conectarInstagram, confirmarChatTelegram, conferirAgora, detectarChatTelegram, enviarClienteYoutube,
  gerarCodigoTelegram, ligarRede, salvarTokenTelegram, testarTelegram, type Resultado,
} from "@/app/(painel)/conexoes/acoes";
import type { Cartao, Estado, Rede } from "@/lib/conexoes";
import { Roteiro, type Passo } from "./Roteiro";

type Props = {
  cartoes: Cartao[];
  seguro: boolean;
  msgInsegura: string;
  aviso: { tom: "ok" | "erro"; texto: string } | null;
  abrir: Rede | null;
};

const nomeRede = (r: Rede): string => (r === "avisos" ? "os avisos" : r === "instagram" ? "o Instagram" : "o YouTube");

const MARCA: Record<Rede, { nome: string; frase: string; fundo: string; icone: ReactNode }> = {
  instagram: {
    nome: "Instagram", frase: "Publica seus Reels e carrosséis.",
    fundo: "bg-gradient-to-br from-fuchsia-500 via-rose-500 to-amber-400",
    icone: <path d="M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm5 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm5.5-1.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" />,
  },
  youtube: {
    nome: "YouTube", frase: "Publica seus Shorts e vídeos.",
    fundo: "bg-gradient-to-br from-red-500 to-red-700",
    icone: <path d="M10 8.5v7l6-3.5-6-3.5ZM4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z" />,
  },
  avisos: {
    nome: "Avisos no Telegram", frase: "Te chama quando algo precisa de você.",
    fundo: "bg-gradient-to-br from-sky-400 to-blue-600",
    icone: <path d="m21 4-18 7.5 5.5 2L10 19l2.5-3.5L17 19 21 4Zm-12 9.5L17 7l-6.5 7.5" />,
  },
};

const ESTADO: Record<Estado, { texto: string; ponto: string; texto_cor: string; anel: string }> = {
  conectado: { texto: "Conectado", ponto: "bg-ok", texto_cor: "text-ok", anel: "border-ok/40" },
  falta: { texto: "Falta conectar", ponto: "bg-aten", texto_cor: "text-aten", anel: "border-aten/40" },
  erro: { texto: "Com erro", ponto: "bg-erro", texto_cor: "text-erro", anel: "border-erro/50" },
  desligada: { texto: "Desligada", ponto: "bg-suave", texto_cor: "text-suave", anel: "border-borda" },
};

export function Conexoes({ cartoes, seguro, msgInsegura, aviso, abrir }: Props) {
  const [aberto, setAberto] = useState<Rede | null>(abrir);
  const prontas = cartoes.filter((c) => c.estado === "conectado").length;
  return (
    <div className="space-y-6">
      <div className="cartao flex items-center gap-4 bg-gradient-to-br from-painel2 to-painel p-4">
        <p className="text-4xl font-bold tabular-nums leading-none">{prontas}<span className="text-xl text-suave">/{cartoes.length}</span></p>
        <div className="min-w-0">
          <p className="font-semibold">{prontas === cartoes.length ? "Tudo conectado" : "Conexões prontas"}</p>
          <p className="text-sm text-suave">Toque em um cartão e o Estúdio guia você, um passo por vez.</p>
        </div>
      </div>

      {aviso ? (
        <p role={aviso.tom === "erro" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 ${aviso.tom === "erro" ? "border-erro/60 text-erro" : "border-ok/50 text-ok"}`}>{aviso.texto}</p>
      ) : null}
      {!seguro ? <p role="alert" className="rounded-xl border border-aten/60 px-4 py-3 text-aten">{msgInsegura}</p> : null}

      <div className={`grid gap-4 ${aberto ? "" : "lg:grid-cols-3"}`}>
        {cartoes.map((c) => (
          <CartaoRede key={c.rede} c={c} seguro={seguro} aberto={aberto === c.rede} alternar={() => setAberto(aberto === c.rede ? null : c.rede)} />
        ))}
      </div>
    </div>
  );
}

function CartaoRede({ c, seguro, aberto, alternar }: { c: Cartao; seguro: boolean; aberto: boolean; alternar: () => void }) {
  const marca = MARCA[c.rede];
  const st = ESTADO[c.estado];
  const id = useId();
  const desligada = c.estado === "desligada";
  const [confirmando, setConfirmando] = useState(false);
  const acao = desligada ? "Ligar" : c.estado === "conectado" ? "Ver detalhes" : c.estado === "erro" ? "Corrigir" : "Conectar";
  return (
    <article className={`cartao overflow-hidden border bg-gradient-to-br from-painel2/60 to-painel ${st.anel}`}>
      <div className="p-4">
        <div className="flex items-start gap-4">
          <span className={`flex size-14 shrink-0 items-center justify-center rounded-2xl text-white shadow-lg ${marca.fundo}`} aria-hidden="true">
            <svg viewBox="0 0 24 24" className="size-7" fill="currentColor">{marca.icone}</svg>
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold leading-tight">{marca.nome}</h2>
            <p className={`mt-1 flex items-center gap-2 text-sm font-semibold ${st.texto_cor}`}>
              <span className={`size-2.5 rounded-full ${st.ponto}`} aria-hidden="true" />{st.texto}
            </p>
          </div>
        </div>
        <p className={`mt-3 break-words ${c.estado === "erro" ? "text-erro" : "text-suave"}`}>
          {c.estado === "conectado" || c.estado === "erro" ? c.resumo : c.estado === "falta" ? marca.frase : c.resumo}
        </p>
        {desligada && c.pecasPresas > 0 ? (
          <p role="status" className="mt-3 rounded-lg border border-aten/60 px-3 py-2 text-aten">
            {c.pecasPresas === 1 ? "1 peça na fila pede" : `${c.pecasPresas} peças na fila pedem`} esta rede e {c.pecasPresas === 1 ? "está parada" : "estão paradas"} por inteiro, mesmo nas outras redes, até você ligar de novo.
          </p>
        ) : null}
        {c.ambiente.length ? (
          <p role="status" className="mt-3 rounded-lg border border-aten/60 px-3 py-2 text-sm text-aten">
            {c.ambiente.join(" e ")} {c.ambiente.length > 1 ? "estão definidas" : "está definida"} no ambiente do painel. O valor do ambiente vale mais que o salvo aqui, e é esse valor que esta tela confere. Para usar o que você cola nesta tela, tire {c.ambiente.length > 1 ? "essas variáveis" : "essa variável"} do ambiente e reinicie o painel.
          </p>
        ) : null}
        {desligada ? (
          <form action={ligarRede} className="mt-4">
            <input type="hidden" name="rede" value={c.rede} />
            <input type="hidden" name="ligar" value="sim" />
            <button className="botao botao-ok w-full">Ligar</button>
          </form>
        ) : (
          <button type="button" onClick={alternar} aria-expanded={aberto} aria-controls={id} className={`botao mt-4 w-full ${c.estado === "conectado" ? "" : "botao-ok"}`}>
            {aberto ? "Fechar" : acao}
          </button>
        )}
      </div>
      {aberto && !desligada ? (
        <div id={id} className="border-t border-borda bg-fundo/40 p-4">
          <Detalhe c={c} seguro={seguro} />
          <div className="mt-6 flex flex-wrap items-center gap-x-5 border-t border-borda pt-3">
            {c.configurado ? (
              <form action={conferirAgora}><button className="min-h-11 text-sm font-semibold text-suave hover:text-texto">Conferir agora</button></form>
            ) : null}
            {!confirmando ? (
              <button type="button" onClick={() => setConfirmando(true)} className="min-h-11 text-sm font-semibold text-suave hover:text-erro">Desligar esta conexão</button>
            ) : null}
          </div>
          {confirmando ? (
            <form action={ligarRede} className="space-y-3 rounded-xl border border-erro/50 p-3" data-confirmar-desligar>
              <p className="text-sm">{c.rede === "avisos"
                ? "Se você desligar, o Estúdio para de mandar avisos no Telegram. As peças continuam saindo normalmente nas redes ligadas."
                : `Se você desligar, toda peça aprovada que pede ${nomeRede(c.rede)} fica parada por inteiro na fila, inclusive nas outras redes em que ela sairia. O Estúdio avisa uma vez no Telegram e a peça espera. Ao ligar de novo, ela sai sozinha se ainda estiver a até 3 horas da hora marcada. Passando disso, você escolhe uma hora nova.`}</p>
              <input type="hidden" name="rede" value={c.rede} />
              <input type="hidden" name="ligar" value="nao" />
              <div className="flex flex-wrap gap-3">
                <button className="botao min-h-11 border-erro/60 text-erro">Sim, desligar</button>
                <button type="button" onClick={() => setConfirmando(false)} className="botao min-h-11">Cancelar</button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function Detalhe({ c, seguro }: { c: Cartao; seguro: boolean }) {
  if (c.rede === "instagram") return <PassosInstagram c={c} seguro={seguro} />;
  if (c.rede === "youtube") return <PassosYoutube c={c} seguro={seguro} />;
  return <PassosTelegram c={c} seguro={seguro} />;
}

// ---------------------------------------------------------------- peças pequenas

function Aviso({ r }: { r: Resultado }) {
  if (r.erro) return <p role="alert" className="rounded-lg border border-erro/60 px-3 py-2 text-erro">{r.erro}</p>;
  if (r.msg) return <p role="status" className="rounded-lg border border-ok/50 px-3 py-2 text-ok">{r.msg}</p>;
  return null;
}

function Externo({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-texto underline underline-offset-4">{children} ↗</a>;
}

/** Formulário de um campo secreto. O valor vai ao servidor e nunca volta. */
function CampoSecreto({ nome, acao, rotulo, botao, seguro }: { nome: string; acao: (e: Resultado, f: FormData) => Promise<Resultado>; rotulo: string; botao: string; seguro: boolean }) {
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

function BotaoAcao({ acao, rotulo, ocupado, seguro = true, tom = "ok" }: { acao: (e: Resultado) => Promise<Resultado>; rotulo: string; ocupado: string; seguro?: boolean; tom?: "ok" | "neutro" }) {
  const [r, enviar, pendente] = useActionState<Resultado>(acao, {});
  return (
    <form action={enviar} className="space-y-3">
      <Aviso r={r} />
      <button disabled={pendente || !seguro} className={`botao w-full ${tom === "ok" ? "botao-ok" : ""}`}>{pendente ? ocupado : rotulo}</button>
    </form>
  );
}

// ---------------------------------------------------------------- Instagram

function PassosInstagram({ c, seguro }: { c: Cartao; seguro: boolean }) {
  const passos: Passo[] = [
    { titulo: "Antes de começar", corpo: (<>
      <p>A conta do Instagram precisa ser <strong>Profissional</strong> (Comercial ou Criador). No app do Instagram, abra seu perfil, o menu, <strong>Configurações e atividade</strong>, <strong>Tipo de conta e ferramentas</strong> e <strong>Mudar para conta profissional</strong>.</p>
      <p>Você também precisa de um perfil pessoal do Facebook. O portal de desenvolvedores da Meta não abre com uma conta de empresa.</p>
      <p className="text-sm">A Meta muda o nome dos botões de tempos em tempos. Se algo estiver diferente, procure o mais parecido.</p>
    </>) },
    { titulo: "Criar o app na Meta", corpo: (<>
      <p><Externo href="https://developers.facebook.com/">Abrir o portal da Meta</Externo></p>
      <p>Entre com seu perfil pessoal do Facebook. Clique em <strong>Meus apps</strong> e depois em <strong>Criar app</strong>. Dê um nome qualquer (ele não aparece para o público) e confirme seu e-mail de contato.</p>
      <p>Quando perguntar o que você quer fazer, escolha a opção sobre <strong>gerenciar mensagens e conteúdo no Instagram</strong>. Se ela não existir, escolha <strong>Outro</strong> e depois o tipo <strong>Empresa</strong>. Clique em <strong>Criar app</strong>.</p>
    </>) },
    { titulo: "Abrir a configuração certa", corpo: (<>
      <p>Dentro do app, procure o produto <strong>Instagram</strong> e clique em <strong>Configuração da API com login do Instagram</strong>. Escolha essa e não a que fala de Página do Facebook.</p>
      <p>Na mesma tela, confira se estas duas permissões estão ativas.</p>
      <ul className="space-y-1 font-mono text-sm text-texto"><li>instagram_business_basic</li><li>instagram_business_content_publish</li></ul>
    </>) },
    { titulo: "Se o app está em desenvolvimento, entre como testador", corpo: (<>
      <p>No menu do app, abra <strong>Funções do app</strong> e depois <strong>Funções</strong>. Clique em <strong>Adicionar pessoas</strong> e escolha <strong>Testador do Instagram</strong>. Digite o @ da sua conta e confirme.</p>
      <p>No app do Instagram, abra <strong>Configurações e atividade</strong>, depois <strong>Apps e sites</strong>, e aceite o convite na aba de convites.</p>
      <p>Para uso na sua própria conta isso basta. Você não precisa enviar o app para análise da Meta.</p>
    </>) },
    { titulo: "Gerar o token", corpo: (<>
      <p>Volte à tela <strong>Configuração da API com login do Instagram</strong>. No bloco <strong>Gere tokens de acesso</strong>, clique em <strong>Adicionar conta</strong>.</p>
      <p>Entre com o Instagram da conta profissional e aceite tudo, inclusive a permissão de publicar. Com a conta na lista, clique em <strong>Gerar token</strong> e copie o token. Ele só aparece agora.</p>
      <p>Você não precisa copiar o ID da conta. O Estúdio descobre sozinho.</p>
    </>) },
    { titulo: "Colar o token", corpo: (<>
      {c.configurado ? <p className="font-semibold text-ok">{c.estado === "erro" ? "Já há um token salvo, mas ele não passou na conferência. Cole um novo." : `Conectado como ${c.instagram?.conta || "sua conta"}. Cole outro token só se quiser trocar.`}</p> : null}
      <CampoSecreto nome="token" acao={conectarInstagram} rotulo="Token do Instagram" botao="Conferir e conectar" seguro={seguro} />
      <p className="text-sm">O token vale cerca de 60 dias. Com a renovação semanal do Estúdio ligada no cron, ele se renova sozinho. O Instagram não informa a data de vencimento, por isso ela não aparece aqui.</p>
    </>) },
  ];
  return <Roteiro passos={passos} inicio={c.configurado ? passos.length - 1 : 0} />;
}

// ---------------------------------------------------------------- YouTube

function Copiar({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="space-y-2">
      <code data-uri className="block select-all break-all rounded-lg border border-borda bg-fundo px-4 py-3 font-mono text-sm text-texto">{texto}</code>
      <button
        type="button"
        onClick={() => { navigator.clipboard?.writeText(texto).then(() => setCopiado(true), () => setCopiado(false)); }}
        className="botao w-full"
      >{copiado ? "Copiado" : "Copiar URI"}</button>
    </div>
  );
}

function EnviarCliente({ seguro }: { seguro: boolean }) {
  const [r, enviar, pendente] = useActionState<Resultado, FormData>(enviarClienteYoutube, {});
  const [texto, setTexto] = useState("");
  const [lido, setLido] = useState("");
  const id = useId();
  useEffect(() => { if (r.ok) setTexto(""); }, [r]);
  async function arquivo(f: File | undefined): Promise<void> {
    if (!f) return;
    if (f.size > 20_000) { setLido("Esse arquivo é grande demais para ser o JSON do cliente."); return; }
    setTexto(await f.text());
    setLido(`Arquivo ${f.name} lido. Toque em Salvar.`);
  }
  return (
    <form action={enviar} className="space-y-3">
      <div>
        <label htmlFor={id} className="rotulo">Conteúdo do JSON do cliente</label>
        <textarea id={id} name="json" value={texto} onChange={(e) => setTexto(e.target.value)} rows={5} spellCheck={false} autoComplete="off" required disabled={!seguro} className="campo font-mono text-sm" />
      </div>
      <div>
        <label htmlFor={`${id}-a`} className="rotulo">Ou envie o arquivo</label>
        <input id={`${id}-a`} type="file" accept=".json,application/json" disabled={!seguro} onChange={(e) => { void arquivo(e.target.files?.[0]); e.target.value = ""; }} className="block w-full text-sm text-suave file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-borda file:bg-painel2 file:px-4 file:font-semibold file:text-texto" />
        {lido ? <p className="mt-1 text-sm text-suave">{lido}</p> : null}
      </div>
      <Aviso r={r} />
      <button disabled={pendente || !seguro} className="botao botao-ok w-full">{pendente ? "Conferindo..." : "Salvar cliente"}</button>
    </form>
  );
}

function PassosYoutube({ c, seguro }: { c: Cartao; seguro: boolean }) {
  const y = c.youtube!;
  const pronto = y.clientePendente || (y.clienteSalvo && y.tipoCliente === "web");
  const passos: Passo[] = [
    { titulo: "Antes de começar", corpo: (<>
      <p>Saiba qual canal você quer usar. Se a sua conta Google tem mais de um canal (por exemplo um pessoal e um de marca), você escolhe qual no último passo. Errar o canal é o engano mais comum.</p>
      <p>Você vai criar um projeto seu no Google Cloud. É gratuito dentro da cota padrão e leva uns 20 minutos.</p>
    </>) },
    { titulo: "Criar o projeto", corpo: (<>
      <p><Externo href="https://console.cloud.google.com/">Abrir o Google Cloud</Externo></p>
      <p>Entre com a conta Google dona do canal. No alto da tela, clique no nome do projeto e depois em <strong>Novo projeto</strong>. Dê um nome, por exemplo o da sua marca, e clique em <strong>Criar</strong>. Confira que o projeto novo está selecionado.</p>
    </>) },
    { titulo: "Ativar a API do YouTube", corpo: (<p>No menu da esquerda, clique em <strong>APIs e serviços</strong> e depois em <strong>Biblioteca</strong>. Pesquise <strong>YouTube Data API v3</strong>, abra e clique em <strong>Ativar</strong>.</p>) },
    { titulo: "Configurar a tela de consentimento", corpo: (<>
      <p>Em <strong>APIs e serviços</strong>, clique em <strong>Tela de consentimento OAuth</strong> (em alguns projetos o nome é <strong>Google Auth Platform</strong>). Se pedir o tipo de usuário, escolha <strong>Externo</strong> e clique em <strong>Criar</strong>.</p>
      <p>Preencha o nome do app, seu e-mail de suporte e seu e-mail de contato. Clique em <strong>Salvar e continuar</strong> até o fim.</p>
      <p>Na tela de <strong>Público</strong> (ou <strong>Status de publicação</strong>), clique em <strong>Publicar app</strong> para ele ficar <strong>Em produção</strong>. Se ficar em Teste, o login vence a cada 7 dias. O aviso de app não verificado pode ser ignorado, você é o único usuário.</p>
    </>) },
    { titulo: "Criar o cliente do tipo Aplicativo da Web", corpo: (<>
      <p>Em <strong>APIs e serviços</strong>, clique em <strong>Credenciais</strong>, depois em <strong>Criar credenciais</strong> e em <strong>ID do cliente OAuth</strong>.</p>
      <p>Em <strong>Tipo de aplicativo</strong>, escolha <strong>Aplicativo da Web</strong> (em inglês, Web application). Dê um nome. Em <strong>URIs de redirecionamento autorizados</strong>, clique em <strong>Adicionar URI</strong> e cole esta URI, igual, sem espaço no fim. Depois clique em <strong>Criar</strong>.</p>
      {y.uriRetorno ? <Copiar texto={y.uriRetorno} /> : <p role="alert" className="rounded-lg border border-aten/60 px-3 py-2 text-aten">Falta a chave url na seção [painel] do estudio.toml. Ela define o endereço de retorno. Preencha e recarregue esta página.</p>}
      <p className="text-sm">Já tem um cliente do tipo App para computador? Ele não serve para conectar pelo painel. Crie este novo, ou mantenha o seu e faça o login pelo terminal com <code className="text-texto">python3 -m estudio youtube login</code>.</p>
    </>) },
    { titulo: "Enviar o arquivo do cliente", corpo: (<>
      <p>Na janela que abre depois de criar, clique em <strong>Fazer o download do JSON</strong>. Abra o arquivo, copie tudo e cole abaixo, ou envie o arquivo. Ele fica guardado só neste computador, com acesso restrito.</p>
      {y.clientePendente ? <p className="font-semibold text-ok">Há um cliente novo esperando. Ele só passa a valer depois que o login com o Google der certo, no próximo passo. Até lá, o que já funciona não muda.</p> : null}
      {!y.clientePendente && y.clienteSalvo ? <p className="font-semibold text-ok">{y.tipoCliente === "web" ? "Já há um cliente salvo. Envie outro só se quiser trocar." : "O cliente salvo hoje é de App para computador. Para conectar pelo painel, envie um do tipo Aplicativo da Web. O login que já funciona continua valendo até o novo dar certo."}</p> : null}
      <EnviarCliente seguro={seguro} />
    </>) },
    { titulo: "Conectar com o Google", corpo: (<>
      {c.estado === "conectado" ? <p className="font-semibold text-ok">Conectado ao canal {y.canal || "do YouTube"}. Confira se é o canal certo.</p> : null}
      {c.estado === "conectado" ? <p role="status" data-aviso-substitui className="rounded-lg border border-aten/60 px-3 py-2 text-aten">Atenção. Conectar de novo substitui a conexão atual. O login que funciona hoje só é trocado quando o novo der certo. Se o Google recusar, nada muda.</p> : null}
      <p>Ao tocar no botão, o Google pede seu login. Se aparecer a lista de canais, <strong>escolha o canal certo</strong>. Se avisar que o Google não verificou o app, clique em <strong>Avançado</strong> e depois em <strong>Acessar</strong>. Isso é esperado, o app é seu. Depois clique em <strong>Continuar</strong> para permitir o acesso.</p>
      {y.hostDiferente ? (
        <p role="alert" data-host-diferente className="rounded-lg border border-aten/60 px-3 py-2 text-aten">Você abriu o painel por um endereço diferente do oficial. Para conectar o Google, abra o painel por <strong className="break-all">{y.hostDiferente}</strong> (o endereço de [painel].url) e volte a este passo.</p>
      ) : pronto && seguro && y.uriRetorno ? (
        <a href="/conexoes/youtube/iniciar" className="botao botao-ok w-full">{c.configurado ? "Conectar de novo com o Google" : "Conectar com o Google"}</a>
      ) : (
        <p className="rounded-lg border border-aten/60 px-3 py-2 text-aten">{!seguro ? "Libere a conexão protegida para continuar." : !y.uriRetorno ? "Falta a URL do painel no estudio.toml (passo 5)." : "Envie antes o arquivo do cliente do tipo Aplicativo da Web (passo 6)."}</p>
      )}
    </>) },
  ];
  return <Roteiro passos={passos} inicio={pronto ? passos.length - 1 : 0} />;
}

// ---------------------------------------------------------------- Telegram

function PassosTelegram({ c, seguro }: { c: Cartao; seguro: boolean }) {
  const t = c.telegram!;
  const passos: Passo[] = [
    { titulo: "Criar o bot", corpo: (<>
      <p><Externo href="https://t.me/BotFather">Abrir o @BotFather</Externo></p>
      <p>No Telegram, mande <strong>/newbot</strong> para ele. Escolha um nome e depois um usuário que termine em <strong>bot</strong>. Ele responde com o <strong>token</strong> do bot. Copie esse token inteiro.</p>
    </>) },
    { titulo: "Colar o token do bot", corpo: (<>
      {t.tokenSalvo ? <p className="font-semibold text-ok">{t.bot ? `Bot ${t.bot} salvo.` : "Já há um token salvo."} Cole outro só se quiser trocar.</p> : null}
      <CampoSecreto nome="token" acao={salvarTokenTelegram} rotulo="Token do bot" botao="Conferir e salvar" seguro={seguro} />
    </>) },
    { titulo: "Falar com o bot", corpo: (<>
      <p>{t.bot ? <>Abra o bot <Externo href={`https://t.me/${t.bot.replace(/^@/, "")}`}>{t.bot}</Externo> no Telegram.</> : "Abra o bot que você criou no Telegram."}</p>
      <p>Toque em <strong>Iniciar</strong>. Depois toque em <strong>Gerar código</strong> aqui, e mande esse código ao bot, sozinho, em uma conversa privada. É assim que o Estúdio sabe que o chat é seu e não de outra pessoa.</p>
      <BotaoAcao acao={gerarCodigoTelegram} rotulo={t.codigo ? "Gerar outro código" : "Gerar código"} ocupado="Gerando..." seguro={seguro && t.tokenSalvo} tom={t.codigo ? "neutro" : "ok"} />
      {t.codigo ? (
        <div className="rounded-xl border border-borda bg-painel p-3 text-center" data-codigo-telegram>
          <p className="text-sm text-suave">Mande este código ao bot. Ele vale por 10 minutos.</p>
          <p className="mt-1 font-mono text-4xl font-bold tracking-widest tabular-nums">{t.codigo}</p>
        </div>
      ) : null}
    </>) },
    { titulo: "Detectar o seu chat", corpo: (<>
      <BotaoAcao acao={detectarChatTelegram} rotulo="Detectar meu chat" ocupado="Procurando..." seguro={seguro && t.tokenSalvo} tom={t.detectado ? "neutro" : "ok"} />
      {t.detectado ? (
        <div className="space-y-3 rounded-xl border border-borda bg-painel p-3">
          <p>Quem mandou o código foi <strong className="break-words">{t.detectado}</strong>. É você?</p>
          <BotaoAcao acao={confirmarChatTelegram} rotulo="Sim, é esse" ocupado="Salvando..." seguro={seguro} />
        </div>
      ) : null}
      {t.chatSalvo ? <p className="font-semibold text-ok">Chat salvo. Avisos ligados.</p> : null}
    </>) },
    { titulo: "Enviar um aviso de teste", corpo: (<>
      <p>Toque no botão. O bot manda uma mensagem curta para você. Se ela chegar, está tudo certo.</p>
      <BotaoAcao acao={testarTelegram} rotulo="Enviar aviso de teste" ocupado="Enviando..." seguro={seguro && t.tokenSalvo && t.chatSalvo} />
    </>) },
  ];
  return <Roteiro passos={passos} inicio={t.tokenSalvo ? (t.chatSalvo ? passos.length - 1 : 2) : 0} />;
}
