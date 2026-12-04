# Conectar o YouTube

Este passo é manual e é só seu. Criar o projeto no Google exige o seu login. Reserve cerca de 20 minutos. No fim você terá dois arquivos, que ficam fora do repositório.

| Arquivo | O que é | Onde fica |
| --- | --- | --- |
| Arquivo do cliente | Identifica o seu projeto no Google | `youtube.arquivo_cliente` no `estudio.toml` |
| Arquivo do token | Prova que você autorizou o canal | `youtube.arquivo_token` no `estudio.toml` |

## Um aviso sobre vídeos presos como privados

O Google trata projetos novos de forma restrita. Em um projeto criado depois de meados de 2020, os vídeos enviados por programa podem ficar **presos como privados** até o Google auditar o app. Isso não é defeito do Estúdio.

O que fazer se acontecer.

1. Publique um vídeo de teste como **não listado** e abra o link. Veja se ele mostra a mensagem de que o vídeo foi bloqueado ou restrito.
2. Se ficou privado, você pode pedir a auditoria pelo formulário de auditoria de serviços de API do YouTube (procure por esse nome no site de ajuda do YouTube). Enquanto ela não sai, o Estúdio continua enviando, e você muda cada vídeo para público no YouTube Studio.

## Antes de começar

Saiba qual canal você quer usar. Se a sua conta Google tem mais de um canal (por exemplo um pessoal e um de marca), no passo 7 você vai escolher qual. Errar o canal é o engano mais comum.

## Passo a passo

### 1. Criar o projeto

1. Entre em **console.cloud.google.com** com a conta Google dona do canal.
2. No alto da tela, clique no nome do projeto (ao lado do logo do Google Cloud) e depois em **Novo projeto**.
3. Dê um nome (por exemplo o nome da sua marca) e clique em **Criar**.
4. Confira no alto da tela que o projeto novo está selecionado.

### 2. Ativar a API do YouTube

1. No menu da esquerda, clique em **APIs e serviços** e depois em **Biblioteca**.
2. Pesquise **YouTube Data API v3**, abra e clique em **Ativar**.

### 3. Configurar a tela de consentimento

1. Em **APIs e serviços**, clique em **Tela de consentimento OAuth** (em alguns projetos o nome é **Google Auth Platform**).
2. Se pedir o tipo de usuário, escolha **Externo** e clique em **Criar**.
3. Preencha o nome do app, o seu e-mail de suporte e o seu e-mail de contato. Clique em **Salvar e continuar** até o fim.
4. Na tela de **Público** (ou **Status de publicação**), clique em **Publicar app** para ele ficar **Em produção**. Se você deixar em **Teste**, o login do Estúdio vence a cada 7 dias.
5. Se aparecer um aviso de que o app não foi verificado, tudo bem. Você é o único usuário.

### 4. Criar as credenciais

1. Em **APIs e serviços**, clique em **Credenciais**.
2. Clique em **Criar credenciais** e depois em **ID do cliente OAuth**.
3. Em **Tipo de aplicativo**, escolha **App para computador** (em inglês, **Desktop app**).
4. Dê um nome e clique em **Criar**.

### 5. Baixar o arquivo do cliente

Na janela que abre, clique em **Fazer o download do JSON**. Guarde o arquivo com cuidado, porque ele contém um segredo.

### 6. Colocar o arquivo no lugar

Copie o arquivo baixado para o caminho que está em `youtube.arquivo_cliente` no seu `estudio.toml`. Se você usou o instalador, esse caminho é `segredos/youtube-cliente.json` dentro da sua pasta de dados.

```
cp ~/Downloads/client_secret_XXXX.json /caminho/da/pasta-de-dados/segredos/youtube-cliente.json
chmod 600 /caminho/da/pasta-de-dados/segredos/youtube-cliente.json
```

Depois abra o `estudio.toml` e confirme que a seção `[youtube]` tem `ativo = true`.

### 7. Fazer o login do canal

```
python3 -m estudio youtube login
```

O programa mostra um endereço. Siga estes passos.

1. Copie o endereço e abra no navegador.
2. Na tela **Escolha uma conta**, clique na sua conta Google.
3. Se aparecer a lista de canais, **escolha o canal certo**.
4. Se o Google avisar **O Google não verificou este app**, clique em **Avançado** e depois em **Acessar (nome do app) (não seguro)**. Isso é esperado, o app é seu.
5. Clique em **Continuar** para permitir o acesso ao YouTube.
6. O navegador vai tentar abrir `localhost` e mostrar uma página de erro de conexão. Isso é normal.
7. Copie o endereço completo da barra do navegador, aquele que começa com `http://localhost:8080` e traz `code=` no meio.
8. Volte ao terminal, cole no campo **Endereço ou código** e aperte Enter.

O programa grava o arquivo do token. Se ele disser que o Google não devolveu o refresh token, abra **myaccount.google.com/permissions**, remova o acesso antigo do seu app e repita este passo.

Se o servidor não tem navegador, faça tudo no seu computador e copie só a barra de endereço de volta para o terminal do servidor.

### 8. Conferir

```
python3 -m estudio conferir
```

A linha do YouTube deve dizer `OK login renovável, canal 'nome do seu canal'`. **Confira se o nome é o canal que você queria.** Se for outro, apague o arquivo do token e repita o passo 7 escolhendo o canal certo.

| O que apareceu | O que fazer |
| --- | --- |
| `FALTA` não achei o arquivo do cliente | Repita os passos 5 e 6 |
| `FALTA` ainda não há login | Faça o passo 7 |
| `ERRO` o Google recusou a renovação | O acesso foi removido ou o app voltou para Teste. Confira o passo 3 e refaça o passo 7 |
| `ERRO` não achei um canal | A conta escolhida não tem canal. Refaça o passo 7 escolhendo um canal |

## Limites que você deve conhecer

- O Google limita quantos vídeos a API envia por dia no projeto padrão. Para uma fila normal de poucos vídeos por dia isso não pesa.
- A capa de um Short só aparece depois que o YouTube termina de processar o vídeo. O Estúdio tenta de novo sozinho.
- Os links do perfil do canal e o banner não se mudam pela API. Faça no YouTube Studio.
