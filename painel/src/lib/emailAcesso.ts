// O e-mail com o código de acesso. Sem importar nada do projeto, para o teste rodar direto no node.

export const ASSUNTO_CODIGO = "Seu código de acesso ao Estúdio";

function escapar(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function montarEmailCodigo(projeto: string, codigo: string, minutos = 10): { assunto: string; texto: string; html: string } {
  const texto = `Seu código de acesso ao ${projeto}\n\n${codigo}\n\nEle vale por ${minutos} minutos, só funciona uma vez e só no aparelho e no navegador em que você o pediu.\nSe não foi você, ignore este e-mail.\n`;
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#18181b">
<div style="max-width:420px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px 28px;border:1px solid #e4e4e7">
<p style="margin:0 0 4px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#71717a">${escapar(projeto)}</p>
<h1 style="margin:0 0 20px;font-size:20px;line-height:1.3">Seu código de acesso</h1>
<p style="margin:0 0 24px;padding:18px 0;text-align:center;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:36px;font-weight:700;letter-spacing:.35em;background:#f4f4f5;border-radius:12px;color:#09090b">${escapar(codigo)}</p>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5">Digite este código na tela de entrada. Ele vale por ${minutos} minutos, só funciona uma vez e só no aparelho e no navegador em que você o pediu.</p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#71717a">Se não foi você, ignore este e-mail.</p>
</div></body></html>`;
  return { assunto: ASSUNTO_CODIGO, texto, html };
}
