import { exigirLogin } from "@/lib/auth";
import { lerFila } from "@/lib/dados";
import { paraAprovar } from "@/lib/telas";
import { PecaLinha } from "@/components/PecaLinha";

export const dynamic = "force-dynamic";

export default async function Tela() {
  await exigirLogin();
  const lista = paraAprovar(lerFila()?.pecas ?? []);
  return (
    <section>
      <h1 className="mb-1 text-2xl font-bold">Aprovação</h1>
      <p className="mb-5 text-suave">Peças prontas para você ver. Abra uma para aprovar, reprovar ou pedir alteração.</p>
      {lista.length === 0 ? (
        <p className="cartao p-5 text-suave">Nenhuma peça esperando o seu ok.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {lista.map((p) => <PecaLinha key={p.id} peca={p} />)}
        </div>
      )}
    </section>
  );
}
