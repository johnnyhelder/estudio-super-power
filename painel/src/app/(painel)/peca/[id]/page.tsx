import Link from "next/link";
import { exigirLogin } from "@/lib/auth";
import { notFound } from "next/navigation";
import { acoesPendentes, ID_PECA, lerPeca } from "@/lib/dados";
import { diaHora, paraCampo } from "@/lib/tempo";
import { acaoPeca } from "@/app/acoes";
import { LinksPost } from "@/components/LinksPost";
import { SeloSituacao } from "@/components/Selo";

export const dynamic = "force-dynamic";

const NOME_ACAO: Record<string, string> = {
  aprovar: "Aprovação enviada", reprovar: "Reprovação enviada", alterar: "Pedido de alteração enviado",
  legenda: "Legenda nova enviada", adiar: "Nova hora enviada", capa: "Troca de capa enviada",
};
const PENDENTE: Record<string, string> = {
  aprovar: "aprovar", reprovar: "reprovar", alterar: "pedir alteração", legenda: "trocar a legenda",
  adiar: "adiar", capa: "trocar a capa", excluir: "excluir",
};

const url = (id: string, nome: string) => `/arquivo/${encodeURIComponent(id)}/${nome.split("/").map(encodeURIComponent).join("/")}`;

export default async function PaginaPeca({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ enviado?: string; erro?: string }> }) {
  await exigirLogin();
  const { id } = await params;
  const { enviado, erro } = await searchParams;
  if (!ID_PECA.test(id)) notFound();
  const peca = lerPeca(id);
  if (!peca) notFound();

  const pendentes = acoesPendentes(id);
  const fechada = peca.situacao === "publicada" || peca.situacao === "publicando";
  const podeEditar = !fechada && !peca.sistema;
  const capaAtual = peca.arquivos.capa_instagram ?? peca.arquivos.capa_youtube ?? null;
  const ehCarrossel = peca.tipo === "carrossel";
  const temYoutube = peca.passos.includes("youtube");
  const falhas = Object.entries(peca.falhas);

  return (
    <article className="space-y-8">
      <div>
        <Link href="/" className="inline-flex min-h-11 items-center text-suave hover:text-texto">‹ Voltar</Link>
        <h1 className="mt-1 text-3xl font-bold leading-tight">{peca.titulo}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <SeloSituacao situacao={peca.situacao} />
          <p className="text-suave">{diaHora(peca.quando)} · {ehCarrossel ? "Carrossel" : "Vídeo"}{peca.camada ? ` · ${peca.camada}` : ""}</p>
        </div>
      </div>

      {enviado ? (
        <p role="status" className="rounded-lg border border-ok/50 px-4 py-3 text-ok">
          {NOME_ACAO[enviado] ?? "Pedido enviado"}. O motor aplica na próxima rodada, em alguns minutos. Esta tela só muda depois disso.
        </p>
      ) : null}
      {erro ? <p role="alert" className="rounded-lg border border-erro/50 px-4 py-3 text-erro">{erro}</p> : null}
      {pendentes.length ? (
        <p className="rounded-lg border border-aten/50 px-4 py-3 text-aten">
          Esperando o motor: {pendentes.map((a) => PENDENTE[a.acao] ?? a.acao).join(", ")}.
        </p>
      ) : null}
      {peca.motivo ? <p className="rounded-lg border border-borda px-4 py-3 text-suave">Motivo da reprovação: {peca.motivo}</p> : null}

      {falhas.length ? (
        <div className="rounded-xl border border-erro/50 p-4">
          <p className="font-bold text-erro">Falhou</p>
          <details className="mt-1">
            <summary className="min-h-11 py-2 text-sm text-suave underline">Ver o que aconteceu</summary>
            <pre className="whitespace-pre-wrap break-words text-sm">{falhas.map(([k, v]) => `${k}: ${v}`).join("\n\n")}</pre>
          </details>
        </div>
      ) : null}
      {peca.problemas.length && !fechada ? (
        <div className="rounded-xl border border-aten/50 p-4">
          <p className="font-bold text-aten">Falta resolver antes de aprovar</p>
          <ul className="mt-1 list-disc pl-5">{peca.problemas.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      ) : null}

      <LinksPost peca={peca} />

      <section aria-label="Mídia">
        {ehCarrossel ? (
          <ol className="flex snap-x gap-3 overflow-x-auto pb-2 lg:grid lg:grid-cols-4 lg:overflow-visible">
            {peca.arquivos.slides.map((s, i) => (
              <li key={s} className="w-64 shrink-0 snap-start lg:w-auto">
                <a href={url(id, s)} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url(id, s)} alt={`Slide ${i + 1} de ${peca.arquivos.slides.length}`} loading="lazy" className="w-full rounded-lg border border-borda" />
                </a>
                <p className="mt-1 text-sm text-suave">Slide {i + 1}</p>
              </li>
            ))}
          </ol>
        ) : peca.arquivos.video ? (
          <video
            controls
            playsInline
            preload="metadata"
            poster={capaAtual ? url(id, capaAtual) : undefined}
            src={url(id, peca.arquivos.video)}
            className="mx-auto max-h-[70dvh] w-full max-w-sm rounded-xl border border-borda bg-black lg:mx-0"
          />
        ) : (
          <p className="text-suave">Esta peça não tem vídeo.</p>
        )}
      </section>

      {podeEditar ? (
        <section aria-label="Decisão" className="space-y-3">
          <form action={acaoPeca}>
            <input type="hidden" name="peca" value={id} />
            <input type="hidden" name="acao" value="aprovar" />
            <button className="botao botao-ok w-full text-lg sm:w-auto" disabled={peca.problemas.length > 0 || peca.aprovada}>
              {peca.aprovada ? "Já aprovada" : "Aprovar"}
            </button>
          </form>

          <Bloco titulo="Reprovar">
            <form action={acaoPeca} className="space-y-3">
              <input type="hidden" name="peca" value={id} />
              <input type="hidden" name="acao" value="reprovar" />
              <label className="rotulo" htmlFor="motivo">Motivo (opcional)</label>
              <textarea id="motivo" name="texto" rows={3} maxLength={500} className="campo" />
              <button className="botao botao-erro">Reprovar peça</button>
            </form>
          </Bloco>

          <Bloco titulo="Pedir alteração">
            <form action={acaoPeca} className="space-y-3">
              <input type="hidden" name="peca" value={id} />
              <input type="hidden" name="acao" value="alterar" />
              <label className="rotulo" htmlFor="alt">O que precisa mudar</label>
              <textarea id="alt" name="texto" rows={4} maxLength={2000} required className="campo" />
              {ehCarrossel ? (
                <div>
                  <label className="rotulo" htmlFor="slide">Slide (opcional)</label>
                  <select id="slide" name="slide" className="campo" defaultValue="">
                    <option value="">A peça toda</option>
                    {peca.arquivos.slides.map((_, i) => <option key={i} value={i + 1}>Slide {i + 1}</option>)}
                  </select>
                </div>
              ) : null}
              <button className="botao">Enviar pedido</button>
              <p className="text-sm text-suave">A aprovação é retirada até a peça ser refeita.</p>
            </form>
          </Bloco>

          <Bloco titulo="Adiar">
            <form action={acaoPeca} className="space-y-3">
              <input type="hidden" name="peca" value={id} />
              <input type="hidden" name="acao" value="adiar" />
              <label className="rotulo" htmlFor="quando">Nova data e hora</label>
              <input id="quando" name="texto" type="datetime-local" required defaultValue={paraCampo(peca.quando)} className="campo" />
              <button className="botao">Mudar hora</button>
            </form>
          </Bloco>

          {peca.arquivos.imagens.length ? (
            <Bloco titulo="Trocar capa">
              <form action={acaoPeca} className="space-y-3">
                <input type="hidden" name="peca" value={id} />
                <input type="hidden" name="acao" value="capa" />
                <fieldset className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  <legend className="rotulo">Escolha a imagem</legend>
                  {peca.arquivos.imagens.map((img, i) => (
                    <label key={img} className="cursor-pointer text-sm has-[:checked]:text-ok">
                      <input type="radio" name="texto" value={img} required defaultChecked={i === 0 && !capaAtual} className="peer sr-only" />
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url(id, img)} alt={img} loading="lazy" className="aspect-square w-full rounded-lg border-2 border-borda object-cover peer-checked:border-ok peer-focus-visible:outline" />
                      <span className="block truncate">{img}{img === capaAtual ? " (atual)" : ""}</span>
                    </label>
                  ))}
                </fieldset>
                <div>
                  <label className="rotulo" htmlFor="rede">Em qual rede</label>
                  <select id="rede" name="rede" className="campo">
                    <option value="instagram">Instagram</option>
                    {temYoutube ? <option value="youtube">YouTube</option> : null}
                  </select>
                </div>
                <button className="botao">Trocar capa</button>
              </form>
            </Bloco>
          ) : null}
        </section>
      ) : null}

      <section aria-label="Legenda">
        <h2 className="mb-2 text-xl font-bold">Legenda do Instagram</h2>
        {podeEditar ? (
          <form action={acaoPeca} className="space-y-3">
            <input type="hidden" name="peca" value={id} />
            <input type="hidden" name="acao" value="legenda" />
            <textarea name="texto" rows={8} maxLength={2200} required defaultValue={peca.legenda} aria-label="Legenda do Instagram" className="campo" />
            <button className="botao">Salvar legenda</button>
          </form>
        ) : (
          <p className="whitespace-pre-wrap rounded-lg border border-borda p-4">{peca.legenda || "Sem legenda."}</p>
        )}
      </section>

      {peca.youtube_titulo ? (
        <Bloco titulo="Texto do YouTube">
          <p className="font-semibold">{peca.youtube_titulo}</p>
          <p className="mt-2 whitespace-pre-wrap text-suave">{peca.youtube_descricao}</p>
        </Bloco>
      ) : null}

      {peca.pedidos.length ? (
        <section>
          <h2 className="mb-2 text-xl font-bold">Pedidos de alteração</h2>
          <ul className="space-y-2">
            {peca.pedidos.map((p, i) => (
              <li key={i} className="rounded-lg border border-borda p-3">
                <p className="text-sm text-suave">{diaHora(p.quando)}{p.slide ? ` · slide ${p.slide}` : ""}</p>
                <p className="whitespace-pre-wrap">{p.texto}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Bloco titulo="Excluir peça">
        <form action={acaoPeca} className="space-y-3">
          <input type="hidden" name="peca" value={id} />
          <input type="hidden" name="acao" value="excluir" />
          <p className="text-suave">
            A peça vai para a lixeira e sai do painel. Nada é apagado de vez. O que já foi publicado continua nas redes.
          </p>
          <label className="flex min-h-12 items-center gap-3">
            <input type="checkbox" name="confirmar" value="sim" required className="size-6" />
            Sim, quero excluir esta peça
          </label>
          <button className="botao botao-erro">Excluir</button>
        </form>
      </Bloco>
    </article>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <details className="cartao">
      <summary className="flex min-h-14 items-center justify-between px-4 text-lg font-semibold">
        {titulo}
        <span aria-hidden className="text-suave">+</span>
      </summary>
      <div className="border-t border-borda p-4">{children}</div>
    </details>
  );
}
