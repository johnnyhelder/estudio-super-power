import { emailDaSessao, exigirLogin } from "@/lib/auth";
import { projeto } from "@/lib/config";
import { faltandoConectar } from "@/lib/conexoes";
import { lerFila, modoAtual } from "@/lib/dados";
import { avisos, paraAprovar } from "@/lib/telas";
import { haQuanto } from "@/lib/tempo";
import { sair } from "../acoes";
import { Menu } from "@/components/Menu";
import { ModoAtual } from "@/components/Modo";

export const dynamic = "force-dynamic";

export default async function LayoutPainel({ children }: { children: React.ReactNode }) {
  await exigirLogin();
  const proj = projeto();
  const email = await emailDaSessao();
  const fila = lerFila();
  const pecas = fila?.pecas ?? [];
  const nAprovar = paraAprovar(pecas).length;
  const lista = avisos(pecas);
  const nAvisos = lista.length;
  const nConexoes = faltandoConectar().length;
  const gravePorFalha = lista.some((a) => a.tipo === "falha");
  const velho = fila && Date.now() - new Date(fila.atualizado).getTime() > 15 * 60 * 1000;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-4">
      <header className="sticky top-0 z-10 -mx-4 mb-6 border-b border-borda bg-fundo px-4 pb-1 pt-2">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-lg font-bold leading-tight">{proj.nome}</p>
            {proj.perfil ? <p className="text-sm text-suave">{proj.perfil}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-3">
            <ModoAtual modo={modoAtual()} />
            {email ? <span className="max-w-[9rem] truncate text-sm text-suave sm:max-w-[16rem]" title={email}>{email}</span> : null}
            <form action={sair}>
              <button className="min-h-11 rounded-lg px-3 text-sm text-suave hover:text-texto">Sair</button>
            </form>
          </div>
        </div>
        <Menu
          itens={[
            { href: "/", texto: "Hoje", fixo: true },
            { href: "/aprovacao", texto: "Aprovação", conta: nAprovar, tom: "aten", fixo: true },
            { href: "/agendadas", texto: "Agendadas" },
            { href: "/publicadas", texto: "Publicadas" },
            { href: "/calendario", texto: "Calendário" },
            { href: "/grade", texto: "Grade" },
            { href: "/imagens", texto: "Imagens", fixo: true },
            { href: "/conexoes", texto: "Conexões", conta: nConexoes, tom: "aten", fixo: true },
            { href: "/avisos", texto: "Avisos", conta: nAvisos, tom: gravePorFalha ? "erro" : "aten" },
            { href: "/comecar", texto: "Começar" },
          ]}
        />
      </header>
      {velho && fila ? (
        <p className="mb-5 rounded-lg border border-aten/50 px-4 py-3 text-aten">
          O resumo foi atualizado {haQuanto(fila.atualizado)}. Se o motor estiver rodando, ele atualiza a cada poucos minutos. Confira se ele está ligado.
        </p>
      ) : null}
      <main>{children}</main>
    </div>
  );
}
