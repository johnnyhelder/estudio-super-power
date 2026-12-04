# Conectar o Instagram

Este passo é manual e é só seu. Nenhum programa, nem uma sessão de IA, consegue criar o app da Meta por você, porque ele exige o seu login e a sua aceitação dos termos. Reserve cerca de 20 minutos.

O jeito mais fácil é pela tela **Conexões** do painel, que mostra estes mesmos passos, um por vez, e no fim recebe o token. Este guia serve como referência e para quem prefere o terminal.

No fim você terá dois valores no arquivo de segredos do Estúdio. Pela tela Conexões você só cola o token e o Estúdio descobre e grava o outro sozinho.

| Valor | Para que serve | Nome no arquivo de segredos |
| --- | --- | --- |
| ID da conta do Instagram | Diz em qual conta publicar | `INSTAGRAM_USER_ID` |
| Token de acesso | É a chave que autoriza publicar | `INSTAGRAM_TOKEN` |

Nunca cole o token em chat, e-mail ou repositório. Se vazar, gere outro (o passo 9 mostra como).

## Antes de começar

1. A conta do Instagram precisa ser **Profissional** (Comercial ou Criador). Se ainda é pessoal, abra o app do Instagram, toque no seu perfil, depois no menu (três linhas) e em **Configurações e atividade**. Procure **Tipo de conta e ferramentas** e toque em **Mudar para conta profissional**.
2. Você precisa de um perfil pessoal do Facebook. O portal de desenvolvedores da Meta não abre com uma conta de empresa. Se você tentar entrar por uma conta de empresa, vai aparecer um erro dizendo que você não tem acesso.

A Meta muda os nomes dos botões de tempos em tempos. Se algum texto abaixo estiver um pouco diferente na sua tela, procure o mais parecido e siga em frente.

## Passo a passo

### 1. Abrir o portal

Entre em **developers.facebook.com** com o seu perfil pessoal do Facebook. Se for a primeira vez, aceite os termos e confirme o seu telefone quando ele pedir.

### 2. Criar o app

1. Clique em **Meus apps** e depois em **Criar app**.
2. Dê um nome ao app (qualquer nome seu, ele não aparece para o público) e confirme o seu e-mail de contato.
3. Quando perguntar o que você quer fazer, escolha a opção que fala de **gerenciar mensagens e conteúdo no Instagram**. Se não existir, escolha **Outro** e depois o tipo **Empresa**.
4. Clique em **Criar app**. A Meta pode pedir a sua senha do Facebook.

### 3. Abrir a configuração certa

Dentro do app, procure o produto **Instagram** e clique em **Configuração da API com login do Instagram**. Escolha essa e não a opção que fala de Página do Facebook. A rota da Página é bem mais complicada e não é a que o Estúdio usa.

### 4. Dar permissão de publicar

Na mesma tela, confira se estas duas permissões estão ativas para o app.

- `instagram_business_basic`
- `instagram_business_content_publish`

### 5. Se o app estiver em modo de desenvolvimento, adicionar você como testador

1. No menu do app, abra **Funções do app** e depois **Funções**.
2. Clique em **Adicionar pessoas** e escolha **Testador do Instagram**.
3. Digite o @ da sua conta do Instagram e confirme.
4. No app do Instagram, abra **Configurações e atividade**, depois **Apps e sites** e, na aba de convites, aceite o convite de testador.

Para uso na sua própria conta isso basta. Você não precisa enviar o app para análise da Meta.

### 6. Gerar o token

1. Volte à tela **Configuração da API com login do Instagram**.
2. No bloco **Gere tokens de acesso**, clique em **Adicionar conta**.
3. Entre com o Instagram da sua conta profissional e aceite tudo, inclusive a permissão de publicar.
4. A conta aparece na lista. Clique em **Gerar token**.
5. Copie o token que aparece. Ele só aparece agora. Esse token já é de longa duração e vale cerca de 60 dias.
6. Na mesma linha da conta você vê o **ID da conta do Instagram**, um número grande. Copie também.

### 7. Guardar no Estúdio

**Pela tela Conexões.** Abra o painel, toque no cartão do Instagram, vá até o último passo e cole o token no campo (ele é de senha e o valor nunca volta para a tela). O Estúdio pergunta ao Instagram de quem é o token e, se estiver certo, grava o token e o número da conta no arquivo de segredos e mostra **Conectado como @seuperfil**. Se o token não valer, a tela explica o motivo e não grava nada. Por segurança, a tela só recebe o token com o painel em HTTPS ou aberto por localhost. O Instagram não informa a data de vencimento do token, por isso ela não aparece lá.

**Pelo terminal.** O jeito mais simples é responder as perguntas do instalador (`python3 -m estudio instalar`), que não mostra o token enquanto você digita.

Se o Estúdio já está instalado, abra o arquivo de segredos (o caminho está em `pastas.env` no `estudio.toml`) e acrescente estas duas linhas, com os seus valores.

```
INSTAGRAM_USER_ID=o-numero-que-voce-copiou
INSTAGRAM_TOKEN=o-token-que-voce-copiou
```

Depois confirme que o arquivo continua protegido com `chmod 600 caminho/do/arquivo`.

### 8. Conferir

```
python3 -m estudio conferir
```

A linha do Instagram deve dizer `OK conectado como @seuperfil`. O Estúdio só lê o perfil nessa conferência. Ele não publica nada.

| O que apareceu | O que fazer |
| --- | --- |
| `FALTA` no Instagram | Falta uma das duas linhas do passo 7. Cole o token na tela Conexões |
| `ERRO` dizendo que a Meta recusou o token | O token foi copiado incompleto ou já venceu. Repita o passo 6 |
| `ERRO` dizendo que o token é de outra conta | O ID ou o token são de contas diferentes. Gere de novo na conta certa |

### 9. Renovar o token (importante)

O token vale cerca de 60 dias. O Estúdio tem um comando que renova sozinho e grava o valor novo no arquivo de segredos.

```
python3 -m estudio token-instagram renovar
```

Programe esse comando para rodar uma vez por semana. Com ele no cron, o token que você colou na tela Conexões se renova sozinho. As linhas de cron sugeridas aparecem no fim do instalador. Se o token chegar a vencer, a renovação não funciona mais e você precisa repetir o passo 6.

## Limites que você deve conhecer

- A publicação pela API não edita a legenda depois de postar. Revise antes de aprovar.
- O Instagram só busca vídeo e imagem por link público. É para isso que existe a configuração de mídia (`[midia]`).
- Um vídeo de Reel deve ser vertical (9:16), com no máximo 90 segundos, em H.264 com áudio AAC.
- Para testar sem publicar, deixe a fila em modo ensaio (sem o arquivo `AO_VIVO`).
