import { exigirLogin } from "@/lib/auth";
import { arquivoDaGradeInvalido, grade } from "@/lib/gradeAtual";
import { EditorGrade } from "@/components/EditorGrade";

export const dynamic = "force-dynamic";

export default async function Grade() {
  await exigirLogin();
  return (
    <section>
      <h1 className="mb-1 text-2xl font-bold">Grade</h1>
      <p className="mb-6 text-suave">A grade é só o plano do dia, e cada peça sai na hora marcada nela.</p>
      {arquivoDaGradeInvalido() ? (
        <p role="alert" className="cartao mb-6 border-erro p-4 text-erro">
          O arquivo da grade está com erro, por isso estou mostrando a grade do arquivo de configuração. Se você salvar aqui, ele será substituído.
        </p>
      ) : null}
      <EditorGrade inicial={grade()} />
    </section>
  );
}
