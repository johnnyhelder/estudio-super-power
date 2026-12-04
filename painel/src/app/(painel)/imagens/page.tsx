import Link from "next/link";
import { exigirLogin } from "@/lib/auth";
import { pastaDados, segredo } from "@/lib/config";
import { varDoServico } from "@/lib/conexoes";
import { BANCOS, buscador, intercalar, limparConsulta, listarBiblioteca, nomeDoBanco, publica, type Banco } from "@/lib/imagens";
import { BotaoApagar, BuscaImagens, CopiarCredito } from "@/components/Imagens";
import type { Busca } from "./acoes";

export const dynamic = "force-dynamic";

const FRASE: Record<Banco, string> = {
  pexels: "Fotos grátis, com o crédito do autor.",
  pixabay: "Fotos grátis de outro banco.",
  unsplash: "Fotos de alta qualidade, também grátis.",
};

export default async function Imagens({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await exigirLogin();
  const { q: bruto } = await searchParams;
  const q = limparConsulta(bruto);
  const chaves = BANCOS.map((b) => ({ banco: b, chave: segredo(varDoServico(b)) }));
  const ligados = chaves.filter((c) => c.chave);
  const faltam = chaves.filter((c) => !c.chave);
  const salvas = listarBiblioteca(pastaDados());

  // Aberta com ?q=, a página só preenche o campo e mostra o que já está no cache. Buscar de verdade exige enviar o formulário.
  const emCache = q ? ligados.map(({ banco }) => buscador().emCache(banco, q)) : [];
  const inicial: Busca = { q, fotos: intercalar(emCache.map((l) => l ?? [])).map(publica), erros: [], buscou: false };

  return (
    <section className="space-y-8">
      <div>
        <h1 className="mb-1 text-2xl font-bold">Imagens</h1>
        <p className="text-suave">Busque fotos grátis em bancos de imagem e salve no Estúdio. O crédito do autor fica guardado junto.</p>
      </div>

      {!ligados.length ? (
        <div className="cartao space-y-4 p-5" data-vazio>
          <h2 className="text-xl font-bold">Conecte um banco de imagens para começar</h2>
          <p className="text-suave">Os três são gratuitos e levam poucos minutos. Basta um para você já poder buscar.</p>
          <ul className="grid gap-3 sm:grid-cols-3">
            {faltam.map(({ banco }) => (
              <li key={banco} className="rounded-xl border border-borda p-4">
                <p className="font-bold">{nomeDoBanco(banco)}</p>
                <p className="mb-3 text-sm text-suave">{FRASE[banco]}</p>
                <Link href={`/conexoes?abrir=${banco}`} className="botao botao-ok w-full">Conectar</Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <BuscaImagens inicial={inicial} ligados={ligados.map((l) => nomeDoBanco(l.banco))} faltam={faltam.map(({ banco }) => ({ id: banco, nome: nomeDoBanco(banco) }))} />
      )}

      <section aria-labelledby="salvas" className="space-y-3">
        <h2 id="salvas" className="text-sm font-semibold uppercase tracking-wide text-suave">Salvas no Estúdio ({salvas.length})</h2>
        {salvas.length ? (
          <ul className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-4" data-salvas>
            {salvas.map((c) => (
              <li key={c.arquivo} className="cartao flex flex-col overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/biblioteca/${c.arquivo}`} alt={c.descricao || `Foto de ${c.autor}`} loading="lazy" decoding="async" className="aspect-[4/3] w-full bg-painel2 object-cover" />
                <div className="flex flex-1 flex-col gap-3 p-3">
                  <p className="break-words text-sm">{c.credito}</p>
                  <p className="text-sm text-suave">{c.licenca}</p>
                  <div className="mt-auto space-y-2">
                    <CopiarCredito texto={c.credito} />
                    <BotaoApagar nome={c.arquivo} />
                    <a href={c.pagina_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Página da foto ↗</a>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cartao p-5 text-suave">Nada salvo ainda. Busque, escolha uma foto e toque em Salvar. Ela fica na pasta de dados do Estúdio, em biblioteca.</p>
        )}
      </section>
    </section>
  );
}
