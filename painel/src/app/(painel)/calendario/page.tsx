import Link from "next/link";
import { exigirLogin } from "@/lib/auth";
import { lerFila, type Peca } from "@/lib/dados";
import { chaveDia, chaveHora, diaCurto, hoje, nomeMes, nomeDiaSemana, partes, partesDoDia } from "@/lib/tempo";
import { tomDaSituacao } from "@/components/Selo";

export const dynamic = "force-dynamic";

const PONTO = { ok: "bg-ok", aten: "bg-aten", erro: "bg-erro", neutro: "bg-suave" } as const;
const d2 = (n: number) => String(n).padStart(2, "0");

export default async function Calendario({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await exigirLogin();
  const { mes } = await searchParams;
  const h = hoje();
  const m = /^(\d{4})-(\d{2})$/.exec(mes ?? "");
  let ano = h.ano, mm = h.mes;
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) { ano = Number(m[1]); mm = Number(m[2]); }
  const anterior = mm === 1 ? `${ano - 1}-12` : `${ano}-${d2(mm - 1)}`;
  const proximo = mm === 12 ? `${ano + 1}-01` : `${ano}-${d2(mm + 1)}`;

  const porDia = new Map<string, Peca[]>();
  for (const p of (lerFila()?.pecas ?? []).filter((x) => !x.sistema && x.situacao !== "reprovada")) {
    const k = chaveDia(partes(p.quando));
    porDia.set(k, [...(porDia.get(k) ?? []), p]);
  }

  const primeiro = new Date(Date.UTC(ano, mm - 1, 1));
  const vazias = (primeiro.getUTCDay() + 6) % 7; // semana começa na segunda
  const diasNoMes = new Date(Date.UTC(ano, mm, 0)).getUTCDate();
  const celulas: (number | null)[] = [...Array(vazias).fill(null), ...Array.from({ length: diasNoMes }, (_, i) => i + 1)];
  while (celulas.length % 7) celulas.push(null);
  const chave = (d: number) => `${ano}-${d2(mm)}-${d2(d)}`;
  const diasComPeca = Array.from({ length: diasNoMes }, (_, i) => i + 1).filter((d) => porDia.has(chave(d)));

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold first-letter:uppercase">{nomeMes(ano, mm)}</h1>
        <div className="flex gap-2">
          <Link href={`/calendario?mes=${anterior}`} className="botao" aria-label="Mês anterior">‹</Link>
          <Link href="/calendario" className="botao">Hoje</Link>
          <Link href={`/calendario?mes=${proximo}`} className="botao" aria-label="Próximo mês">›</Link>
        </div>
      </div>

      <div className="hidden md:block">
        <div className="mb-1 grid grid-cols-7 gap-1 text-sm text-suave">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => <p key={d} className="px-2 uppercase">{nomeDiaSemana(d)}</p>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {celulas.map((d, i) => {
            const pecas = d ? porDia.get(chave(d)) ?? [] : [];
            const ehHoje = d !== null && ano === h.ano && mm === h.mes && d === h.dia;
            return (
              <div key={i} className={`min-h-28 rounded-lg border p-2 ${d ? "border-borda bg-painel" : "border-transparent"} ${ehHoje ? "ring-2 ring-texto" : ""}`}>
                {d ? <p className="mb-1 text-sm font-bold text-suave">{d}</p> : null}
                <ul className="space-y-1">
                  {pecas.slice(0, 3).map((p) => (
                    <li key={p.id}>
                      <Link href={`/peca/${encodeURIComponent(p.id)}`} className="flex items-center gap-1.5 truncate text-sm hover:underline">
                        <span aria-hidden className={`size-2 shrink-0 rounded-full ${PONTO[tomDaSituacao(p.situacao)]}`} />
                        <span className="tabular-nums text-suave">{chaveHora(partes(p.quando))}</span>
                        <span className="truncate">{p.titulo}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {pecas.length > 3 ? <p className="mt-1 text-sm text-suave">+{pecas.length - 3}</p> : null}
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-4 md:hidden">
        {diasComPeca.length === 0 ? <p className="cartao p-5 text-suave">Nenhuma peça neste mês.</p> : null}
        {diasComPeca.map((d) => (
          <div key={d}>
            <p className="mb-1 font-bold">{diaCurto(partesDoDia(ano, mm, d))}</p>
            <ul className="space-y-1">
              {(porDia.get(chave(d)) ?? []).map((p) => (
                <li key={p.id}>
                  <Link href={`/peca/${encodeURIComponent(p.id)}`} className="cartao flex min-h-12 items-center gap-3 px-4 py-2">
                    <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${PONTO[tomDaSituacao(p.situacao)]}`} />
                    <span className="tabular-nums text-suave">{chaveHora(partes(p.quando))}</span>
                    <span className="truncate">{p.titulo}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <p className="mt-5 text-sm text-suave">
        <span className="mr-4"><span className="mr-1 inline-block size-2 rounded-full bg-ok" />Aprovada ou publicada</span>
        <span className="mr-4"><span className="mr-1 inline-block size-2 rounded-full bg-aten" />Pede atenção</span>
        <span className="mr-4"><span className="mr-1 inline-block size-2 rounded-full bg-erro" />Falhou</span>
        <span><span className="mr-1 inline-block size-2 rounded-full bg-suave" />Outras</span>
      </p>
    </section>
  );
}
