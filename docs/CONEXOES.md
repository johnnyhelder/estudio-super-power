# Conexões do Estúdio, em poucas linhas

Tudo se liga pela tela **Conexões** do painel, com um passo a passo por cartão. Nada é obrigatório. Em uma instalação nova, a primeira entrada no painel mostra a tela **Primeiros passos**, onde você escolhe, para cada item, **Conectar agora**, **Depois** ou **Não vou usar**.

Regras que valem para todas.

- A chave que você cola vai para o servidor do painel, que confere com o serviço e só então grava no arquivo de segredos. Chave errada não é gravada. A chave nunca volta para o navegador, a tela só mostra o estado, o saldo ou o nome da conta.
- O valor de uma variável definida no ambiente do painel vale mais que o do arquivo. A tela avisa quando isso acontece.
- Preço e limites mudam. Onde estiver escrito "confira no site do serviço", é isso mesmo. Este guia não promete valor.

## O que funciona hoje

| Conexão | Para que serve hoje | Custo |
|---|---|---|
| Instagram | Publica Reels e carrosséis na hora marcada. | Sem custo do lado do Estúdio. |
| YouTube | Publica Shorts e vídeos. | Sem custo do lado do Estúdio. |
| Avisos no Telegram | Te chama quando algo precisa de você. | Grátis. |
| Acesso por e-mail | Entra no painel com um código no e-mail. Usa o Resend. | O Resend tem plano gratuito, confira os limites no site. |
| Pexels, Pixabay e Unsplash | Alimentam a tela **Imagens**, que busca fotos e salva com o crédito do autor. | Gratuitos, com limite de pedidos. Confira os limites no site de cada um. |

## O que só guarda a chave por enquanto

Estes três cartões já conferem a chave e mostram o saldo, mas **a função ainda não existe no Estúdio**. Ela chega numa próxima versão. Você pode esperar para conectar.

- **Firecrawl** (pesquisa de assuntos na internet). Mostra os créditos restantes. Tem plano gratuito, confira o preço no site.
- **ElevenLabs** (narração com voz de IA). Mostra os caracteres livres. Tem plano gratuito pequeno, confira o preço no site.
- **HeyGen** (vídeo com avatar). Mostra o saldo da carteira, quando a conta tem uma. O uso da API costuma ser pago, confira o preço no site antes de ligar.

## Máquina com GPU

Um computador com placa NVIDIA, acessado por ssh, para editar vídeo. Nesta versão o Estúdio **só guarda a conexão e testa**: o botão **Testar conexão** mostra o nome da placa, a temperatura e se o ffmpeg de lá usa o NVENC. A edição de vídeo pela placa chega numa próxima versão. O passo a passo para criar a chave de acesso está em `docs/GPU-SSH.md`.

O endereço é um apelido do arquivo de configuração do ssh, ou `usuario@endereco`. Não pode ter espaço, hífen no começo nem símbolos como `;`, crase ou cifrão. O teste roda sem shell, com `BatchMode`, e os comandos que vão para a outra máquina são fixos.

As escolhas ficam em `conexoes.json` e valem mais que a seção `[gpu]` do `estudio.toml`, no painel e no motor.

## Ainda não existe

- **TikTok.** Chega numa versão seguinte.
- **Anúncios (Meta, Google e TikTok).** Chegam numa versão seguinte.

Os dois aparecem nos Primeiros passos marcados como "chega em breve", para você saber o que vem, e não têm cartão em Conexões.

## A tela Imagens

Busca nos bancos que você conectou (um já basta), mostra as fotos em uma grade com o nome do autor e o banco, e o botão **Salvar** baixa a foto no servidor, em `<pasta de dados>/biblioteca/`. Ao lado de cada foto fica um arquivo `.json` com o autor, o banco, o link da página da foto, a licença e o texto de crédito. A tela lista as fotos salvas e tem um botão para copiar o crédito.

- O Pixabay exige guardar cada busca por 24 horas, e o Estúdio faz isso. Nos outros dois, a busca fica guardada por 5 minutos.
- O servidor só baixa de endereços `https` dos três bancos (`images.pexels.com`, `pixabay.com`, `cdn.pixabay.com` e `images.unsplash.com`), até 25 MB, só JPEG, PNG ou WebP, e não segue redirecionamento para fora dessa lista.
- O nome do arquivo salvo é inventado pelo servidor, nunca vem do navegador.
- No Unsplash, ao salvar o Estúdio avisa o banco do download, como a regra da API deles pede.
- As buscas ficam em memória por 5 minutos e há um limite de buscas por minuto, para respeitar os limites gratuitos dos bancos.
- Os bancos pedem ou agradecem o crédito do autor. Use o texto copiado ao publicar e confira a licença de cada banco, ela mora no link da foto.

## Primeiros passos

A tela fica em `/comecar` e também no menu, em **Começar**, e há um link para ela no fim da tela Conexões. As escolhas ficam em `conexoes.json`. O que você marcar como **Não vou usar** sai da contagem de pendências e fica recolhido em Conexões, com um botão **Voltar a usar**. Isso só esconde o cartão, não desliga nada. Instalação que já tinha alguma conexão feita antes desta versão não é levada para a tela.
