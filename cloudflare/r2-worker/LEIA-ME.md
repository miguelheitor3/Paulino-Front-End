# Worker para o bucket de mídias R2

O endpoint autenticado `GET /admin/storage-usage` soma o tamanho e a quantidade de objetos dos buckets `imoveis` e `imoveis-privado`; o dashboard usa esses dados para mostrar uma fotografia do armazenamento atual. A franquia R2 é medida em GB-mês, então o percentual apresentado é uma referência calculada sobre o tamanho atual e não substitui o valor oficial de uso/faturamento da conta Cloudflare. Outros buckets da conta não entram nessa soma. Para atualizar o Worker após mudanças, execute `npx wrangler deploy` nesta pasta.

Este Worker é a porta de upload e exclusão do bucket `imoveis`. O bucket continua público somente para leitura pelo domínio `midia.paulinoimobiliaria.com.br`; gravação e exclusão exigem sessão Supabase e um dos e-mails autorizados. Fotos internas ficam no bucket separado `imoveis-privado`, sem domínio público. As rotas `/private-objects/:chave` exigem autenticação de administrador para leitura, upload e exclusão.

## Preparar e publicar

Faça estes passos na ordem. Eles habilitam o bucket privado sem alterar o bucket público usado pelas fotos dos anúncios.

1. No Cloudflare, abra **R2 Object Storage** e crie um bucket chamado exatamente `imoveis-privado`. Deixe a classe **Standard** e mantenha **Public access** desativado. Não ative `r2.dev` nem associe um domínio ao bucket.
2. No Supabase do projeto Paulino, abra **SQL Editor > New query**. Cole e execute o conteúdo de `supabase/migrations/202611300001_add_foto_frente_privada.sql`:

   ```sql
   ALTER TABLE public.imoveis
     ADD COLUMN IF NOT EXISTS foto_frente text;
   ```

3. No computador com o repositório, abra o PowerShell na pasta `cloudflare/r2-worker` e execute:

   ```powershell
   npx wrangler login
   ```

   Autorize a conta Cloudflare que contém os buckets. Se o Wrangler perguntar para instalar, confirme.

4. Configure o e-mail (ou e-mails) autorizados a ver as imagens. Use o mesmo endereço de login do painel administrativo. Para vários, separe por vírgulas:

   ```powershell
   npx wrangler secret put ADMIN_EMAILS
   ```

   Cole o(s) endereço(s) quando o Wrangler solicitar.

5. Configure a chave pública `anon` do Supabase. Ela pode ser copiada de `window.SUPABASE_ANON_KEY` em `assets/config.js` ou de **Supabase > Project Settings > API**. Não use a chave `service_role`:

   ```powershell
   npx wrangler secret put SUPABASE_ANON_KEY
   ```

6. Publique o Worker:

   ```powershell
   npx wrangler deploy
   ```

   O arquivo `wrangler.toml` já conecta o Worker ao bucket público `imoveis` e ao privado `imoveis-privado`. A URL `R2_WORKER_URL` já está configurada em `assets/config.js`; se o Wrangler mostrar uma URL diferente, atualize essa variável com o endereço `workers.dev` publicado.

7. Publique o site com as alterações de `admin.html` e a migração aplicada. No painel, abra um imóvel, selecione a foto em **Foto da frente da casa** e salve. Edite o imóvel novamente para confirmar que a prévia carrega. A galeria pública continua usando apenas o campo `fotos`.

Nunca configure `service_role` no Worker ou no site. O Worker usa a chave `anon` apenas para validar a sessão no Auth do Supabase. A chave não autoriza por si só o acesso à foto: a rota privada também confere o token de sessão e o endereço contra `ADMIN_EMAILS`.

## Uso gratuito

Um bucket adicional não tem cobrança dentro da franquia de R2. Os limites de R2 são compartilhados entre os buckets da conta: 10 GB-mês em Standard, 1 milhão de operações Class A e 10 milhões Class B por mês, com transferência de saída gratuita. Cada visualização privada passa pelo Worker e conta como requisição do Workers Free (limite de 100.000 por dia). Acompanhe **R2 > Metrics/Usage** e **Workers & Pages > paulino-r2-media > Metrics** no painel Cloudflare. Consulte os [preços do R2](https://developers.cloudflare.com/r2/pricing/) e os [limites do Workers](https://developers.cloudflare.com/workers/platform/limits/) para os números atuais.

## Ativação da migração

`R2_STORAGE_ENABLED` permanece `false` por segurança: enquanto isso, o projeto continua lendo, enviando e apagando no Supabase. Primeiro copie os objetos existentes do bucket Supabase `fotos-imoveis` para o bucket R2 `imoveis`, mantendo os caminhos. Confira fotos e vídeos no domínio público. Só então altere `R2_STORAGE_ENABLED` para `true` e publique o site.

Não apague o bucket antigo até confirmar que todos os imóveis carregam as mídias pelo R2 e que cadastro, edição e exclusão estão funcionando.
