import Link from "next/link";
import { exigirLogin } from "@/lib/auth";
import { ITENS, type IdItem, type Item } from "@/lib/catalogo";
import { itensConectados, primeiroAcesso } from "@/lib/conexoes";
import { FALHA_GRAVAR } from "@/lib/barreira";
import { Selo } from "@/components/Selo";
import { concluirPrimeiroAcesso, escolherItem } from "./acoes";

export const dynamic = "force-dynamic";

type Escolha = "depois" | "nao";

/** Uma frase curta por item, só para esta tela. Os textos longos continuam nos cartões de Conexões. */
const CURTA: Record<IdItem, string> = {
  instagram: "Publica Reels e carrosséis.",
  youtube: "Publica Shorts e vídeos.",
  avisos: "Avisa você no celular.",
  acesso: "Entre com código no e-mail.",
  pexels: "Fotos grátis com crédito.",
  pixabay: "Mais fotos grátis.",
  unsplash: "Fotos grátis de alta qualidade.",
  firecrawl: "Pesquisa. Só guarda a chave.",
  elevenlabs: "Voz de IA. Só guarda a chave.",
  heygen: "Avatar em vídeo. Só guarda a chave.",
  gpu: "Placa NVIDIA. Só testa a conexão.",
  tiktok: "Publicar no TikTok.",
  anuncios: "Criar e acompanhar anúncios.",
};

const ROTULO: Record<string, string> = { "Máquina com GPU": "Máquina", "Chega em breve": "Em breve" };

const ICONE: Record<string, string> = {
  Publicar: "M3 11 21 3l-6 18-3-8-9-2Z",
  Avisos: "M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7Zm4 10a2 2 0 0 0 4 0",
  Acesso: "M4 6h16v12H4V6Zm0 1 8 6 8-6",
  Imagens: "M4 5h16v14H4V5Zm0 11 5-5 4 4 3-3 4 4M9 9.5h.01",
  Pesquisa: "M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm5 12 4 4",
  Voz: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm-6 8a6 6 0 0 0 12 0m-6 6v4",
  Avatar: "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm-7 16a7 7 0 0 1 14 0",
  "Máquina com GPU": "M7 7h10v10H7V7Zm3-4v4m4-4v4m-4 10v4m4-4v4M3 10h4m-4 4h4m10-4h4m-4 4h4",
};

function Icone({ grupo }: { grupo: string }) {
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-md border border-borda bg-painel2 text-suave" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={ICONE[grupo] ?? ICONE.Publicar} />
      </svg>
    </span>
  );
}

function Escolher({ id, escolha, atual, children }: { id: string; escolha: Escolha; atual: boolean; children: string }) {
  // tocar de novo na escolha atual desfaz
  return (
    <form action={escolherItem}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="escolha" value={atual ? "limpar" : escolha} />
      <button
        aria-pressed={atual}
        className={`min-h-11 whitespace-nowrap rounded-lg border px-2.5 text-sm font-semibold transition ${atual ? "border-suave bg-borda text-texto" : "border-transparent text-suave hover:text-texto"}`}
      >
        {children}
      </button>
    </form>
  );
}

function Linha({ item, conectado, escolha }: { item: Item; conectado: boolean; escolha?: Escolha }) {
  const naoVai = !conectado && escolha === "nao";
  return (
    <li className={`flex flex-col px-3 pt-1.5 sm:px-4 sm:max-lg:flex-row sm:max-lg:items-center sm:max-lg:justify-between sm:max-lg:gap-4 sm:max-lg:pb-2 ${naoVai ? "opacity-60" : ""}`} data-item={item.id}>
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 font-bold leading-snug"><Icone grupo={item.grupo} /><span className="min-w-0 break-words">{item.nome}</span></h3>
        <p className="text-sm leading-snug text-suave">{CURTA[item.id]}</p>
      </div>
      <div className="-ml-2.5 flex items-center gap-x-0.5 max-[360px]:flex-wrap sm:max-lg:ml-0 sm:max-lg:shrink-0">
        {conectado ? (
          <>
            <Link href={`/conexoes?abrir=${item.id}`} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold text-suave underline underline-offset-4 hover:text-texto">Ver</Link>
            <span className="ml-auto mr-3 sm:max-lg:mr-0"><Selo texto="Conectado" tom="ok" /></span>
          </>
        ) : naoVai ? (
          <>
            <span className="px-3 text-sm font-semibold text-suave">Não vou usar</span>
            <Escolher id={item.id} escolha="nao" atual>Desfazer</Escolher>
          </>
        ) : (
          <>
            <Escolher id={item.id} escolha="depois" atual={escolha === "depois"}>Depois</Escolher>
            <Escolher id={item.id} escolha="nao" atual={false}>Não vou usar</Escolher>
            <Link href={`/conexoes?abrir=${item.id}`} className="botao botao-ok ml-auto mr-2.5 h-11 min-h-0 px-3.5 py-0 text-sm sm:max-lg:ml-3 sm:max-lg:mr-0">Conectar</Link>
          </>
        )}
      </div>
    </li>
  );
}

export default async function Comecar({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  await exigirLogin();
  const { erro } = await searchParams;
  const p = primeiroAcesso();
  const ligados = itensConectados();
  const reais = ITENS.filter((i) => !i.breve);
  const prontos = reais.filter((i) => ligados[i.id]).length;
  const grupos = [...new Set(reais.map((i) => i.grupo))];
  const breve = ITENS.filter((i) => i.breve);
  return (
    <div className="mx-auto -mb-6 max-w-5xl space-y-5 pb-2">
      {erro === "gravar" ? <p role="alert" className="rounded-xl border border-erro/60 px-4 py-2 text-erro">{FALHA_GRAVAR}</p> : null}
      <header className="cartao bg-gradient-to-br from-painel2 to-painel p-3.5 sm:p-5">
        <h1 className="text-xl font-bold leading-tight sm:text-3xl">Bem-vindo ao Estúdio</h1>
        <p className="mt-1 text-suave">Conecte só o que quiser usar. Dá para mudar depois.</p>
        <p className="mt-2 flex items-baseline gap-2"><span className="text-3xl font-bold tabular-nums">{prontos}</span><span className="text-suave">de {reais.length} conectados</span></p>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-fundo" role="progressbar" aria-valuemin={0} aria-valuemax={reais.length} aria-valuenow={prontos} aria-label="Serviços conectados"><div className="h-full rounded-full bg-ok" style={{ width: `${Math.round((prontos / reais.length) * 100)}%` }} /></div>
      </header>

      <div className="lg:columns-2 lg:gap-5">
        {grupos.map((g) => {
          const itens = reais.filter((i) => i.grupo === g);
          const n = itens.filter((i) => ligados[i.id]).length;
          return (
            <section key={g} aria-labelledby={`grupo-${g}`} className="mb-2.5 break-inside-avoid space-y-1.5">
              <h2 id={`grupo-${g}`} className="px-1 text-xs font-semibold uppercase tracking-wide text-suave">{ROTULO[g] ?? g} · {n} de {itens.length}</h2>
              <ul className="cartao divide-y divide-borda">
                {itens.map((i) => <Linha key={i.id} item={i} conectado={!!ligados[i.id]} escolha={p.escolhas[i.id]} />)}
              </ul>
            </section>
          );
        })}
        <section aria-labelledby="grupo-breve" className="mb-2.5 break-inside-avoid space-y-1.5">
          <h2 id="grupo-breve" className="px-1 text-xs font-semibold uppercase tracking-wide text-suave">Em breve</h2>
          <ul className="cartao divide-y divide-borda">
            {breve.map((i) => (
              <li key={i.id} className="px-3 py-1.5 sm:px-4" data-item={i.id}>
                <h3 className="break-words font-bold leading-snug">{i.id === "anuncios" ? "Anúncios" : i.nome}</h3>
                <p className="text-sm leading-snug text-suave">{i.id === "anuncios" ? "Meta, Google e TikTok." : "Publicar no TikTok."} Ainda não funciona.</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="sticky bottom-16 -mx-4 border-t border-borda bg-fundo/95 px-4 py-1.5 backdrop-blur sm:bottom-0">
        <form action={concluirPrimeiroAcesso} className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <p className="min-w-0 text-sm leading-snug text-suave">Pode concluir sem conectar tudo.</p>
          <button className="botao botao-ok min-h-11 shrink-0 px-6">{p.concluido ? "Voltar ao painel" : "Concluir"}</button>
        </form>
      </div>
    </div>
  );
}
