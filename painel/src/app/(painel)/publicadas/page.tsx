import { exigirLogin } from "@/lib/auth";
import { lerFila } from "@/lib/dados";
import { publicadas } from "@/lib/telas";
import { LinksPost } from "@/components/LinksPost";
import { PecaLinha } from "@/components/PecaLinha";

export const dynamic = "force-dynamic";

export default async function Tela() {
  await exigirLogin();
  const lista = publicadas(lerFila()?.pecas ?? []).slice().reverse();
  return (
    <section>
      <h1 className="mb-1 text-2xl font-bold">Publicadas</h1>
      <p className="mb-5 text-suave">As mais recentes primeiro. O resumo guarda os últimos 14 dias.</p>
      {lista.length === 0 ? (
        <p className="cartao p-5 text-suave">Ainda não há peça publicada nos últimos 14 dias.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {lista.map((p) => (
            <div key={p.id} className="space-y-2">
              <PecaLinha peca={p} />
              <div className="px-1"><LinksPost peca={p} /></div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
