import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirLogin } from "@/lib/auth";
import { faltandoConectar, nomeDaRede, precisaDoPrimeiroAcesso } from "@/lib/conexoes";
import { grade } from "@/lib/gradeAtual";
import { lerFila, type Peca } from "@/lib/dados";
import { precisaDeVoce, agendadas, publicadas } from "@/lib/telas";
import { chaveDia, chaveHora, diaCurto, hoje, partes } from "@/lib/tempo";
import { PecaLinha } from "@/components/PecaLinha";

export const dynamic = "force-dynamic";

function AvisoConexoes() {
  const falta = faltandoConectar();
  if (!falta.length) return null;
  return (
    <p role="status" className="rounded-xl border border-aten/50 px-4 py-3 text-aten">
      Falta conectar {falta.map(nomeDaRede).join(" e ")}. <Link href="/conexoes" className="font-semibold underline underline-offset-4">Abrir Conexões</Link>
    </p>
  );
}

export default async function Hoje({ searchParams }: { searchParams: Promise<{ enviado?: string }> }) {
  await exigirLogin();
  // instalação nova passa primeiro pela tela de boas-vindas
  if (precisaDoPrimeiroAcesso()) redirect("/comecar");
  const { enviado } = await searchParams;
  const fila = lerFila();
  const agora = hoje();
  const dia = chaveDia(agora);

  if (!fila) {
    return (
      <div className="space-y-4">
      <AvisoConexoes />
      <div className="cartao p-6">
        <h1 className="mb-2 text-2xl font-bold">Ainda não há dados</h1>
        <p className="text-suave">
          O motor ainda não gravou o resumo da fila. Rode <code className="text-texto">python3 -m estudio fila snapshot</code> ou espere a próxima rodada dele.
        </p>
      </div>
      </div>
    );
  }

  const pecas = fila.pecas.filter((p) => !p.sistema);
  const deHoje = pecas.filter((p) => chaveDia(partes(p.quando)) === dia);
  const vagas = grade().filter((v) => v.dias.includes(agora.dow));
  const usadas = new Set<string>();
  const nasVagas = vagas.map((v) => {
    const achadas = deHoje.filter((p) => p.situacao !== "reprovada" && chaveHora(partes(p.quando)) === v.hora);
    achadas.forEach((p) => usadas.add(p.id));
    return { vaga: v, pecas: achadas };
  });
  const fora = deHoje.filter((p) => !usadas.has(p.id));
  const agoraHora = chaveHora(agora);
  const urgentes = precisaDeVoce(fila.pecas);
  const nAprov = agendadas(fila.pecas).length;
  const nPub = publicadas(fila.pecas).filter((p) => chaveDia(partes(p.quando)) === dia).length;

  return (
    <div className="space-y-8">
      <AvisoConexoes />
      {enviado === "excluir" ? <p className="rounded-lg border border-ok/50 px-4 py-3 text-ok">Pedido de exclusão enviado. A peça sai do painel quando o motor aplicar.</p> : null}

      {urgentes.length ? (
        <section aria-labelledby="urg">
          <h2 id="urg" className="mb-3 text-xl font-bold">Precisa de você ({urgentes.length})</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {urgentes.slice(0, 6).map((p) => <PecaLinha key={p.id} peca={p} />)}
          </div>
          {urgentes.length > 6 ? <Link href="/aprovacao" className="mt-3 inline-block text-suave underline">Ver todas</Link> : null}
        </section>
      ) : (
        <p className="cartao p-4 text-suave">Nada esperando por você agora.</p>
      )}

      <section aria-labelledby="hoje">
        <h2 id="hoje" className="mb-1 text-xl font-bold">Hoje, {diaCurto(agora)}</h2>
        <p className="mb-3 text-sm text-suave">{nPub} publicada{nPub === 1 ? "" : "s"} hoje · {nAprov} agendada{nAprov === 1 ? "" : "s"} no total</p>
        {vagas.length === 0 && deHoje.length === 0 ? (
          <p className="cartao p-4 text-suave">Hoje não tem vaga na grade.</p>
        ) : null}
        <ul className="space-y-3">
          {nasVagas.map(({ vaga, pecas: achadas }) => (
            <li key={vaga.hora} className="grid gap-2 sm:grid-cols-[8rem_1fr] sm:gap-4">
              <div className="flex items-baseline gap-2 sm:block">
                <p className="text-2xl font-bold tabular-nums">{vaga.hora}</p>
                <p className="text-sm text-suave">{vaga.rotulo}</p>
              </div>
              <div className="space-y-2">
                {achadas.length ? achadas.map((p) => <PecaLinha key={p.id} peca={p} mostrarDia={false} />) : (
                  <p className="rounded-xl border border-dashed border-borda p-4 text-suave">
                    {vaga.hora < agoraHora ? "Passou sem peça." : "Vaga vazia. Nenhuma peça marcada para esta hora."}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {fora.length ? <ForaDaGrade pecas={fora} /> : null}
    </div>
  );
}

function ForaDaGrade({ pecas }: { pecas: Peca[] }) {
  return (
    <section aria-labelledby="fora">
      <h2 id="fora" className="mb-3 text-xl font-bold">Outras de hoje</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {pecas.map((p) => <PecaLinha key={p.id} peca={p} mostrarDia={false} />)}
      </div>
    </section>
  );
}
