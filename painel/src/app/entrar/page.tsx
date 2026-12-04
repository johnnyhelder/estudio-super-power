import { redirect } from "next/navigation";
import { loginConfigurado, logado, modoLogin } from "@/lib/auth";
import { projeto } from "@/lib/config";
import { Formulario } from "./Formulario";
import { FormularioEmail } from "./FormularioEmail";

export const dynamic = "force-dynamic";

export default async function Entrar() {
  if (await logado()) redirect("/");
  const proj = projeto();
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-10">
      <p className="text-sm text-suave">Estúdio</p>
      <h1 className="mb-6 text-3xl font-bold">{proj.nome}</h1>
      {!loginConfigurado() ? (
        <p className="rounded-lg border border-aten/50 px-4 py-3 text-aten">
          O painel ainda não tem senha. Defina a senha e o segredo de sessão no arquivo de segredos (veja docs/PAINEL.md) e reinicie.
        </p>
      ) : modoLogin() === "email" ? (
        <FormularioEmail />
      ) : (
        <Formulario />
      )}
    </main>
  );
}
