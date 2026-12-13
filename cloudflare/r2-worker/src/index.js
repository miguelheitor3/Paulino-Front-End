const MAX_UPLOAD_BYTES = 50 * 1000 * 1000;
// Storage pode ter nomes de arquivo com espaços, acentos e parênteses.
// Bloqueia separadores adicionais, query/hash e caracteres de controle.
const KEY_PATTERN = /^[^/\\?#\u0000-\u001F\u007F]+\/[^/\\?#\u0000-\u001F\u007F]+$/u;

function responseJson(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "https://www.paulinoimobiliaria.com.br,https://paulinoimobiliaria.com.br")
    .split(",").map(value => value.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

async function validarAdmin(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return { ok: false, status: 401, error: "Sessão necessária." };
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.ADMIN_EMAILS) {
    return { ok: false, status: 500, error: "Configuração de autenticação incompleta no Worker." };
  }

  const resposta = await fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` }
  });
  if (!resposta.ok) return { ok: false, status: 401, error: "Sessão expirada. Entre novamente." };
  const usuario = await resposta.json();
  const admins = String(env.ADMIN_EMAILS).split(",").map(email => email.trim().toLowerCase()).filter(Boolean);
  if (!admins.includes(String(usuario.email || "").toLowerCase())) {
    return { ok: false, status: 403, error: "Esta conta não pode alterar arquivos." };
  }
  return { ok: true };
}

function validarChave(chave) {
  return KEY_PATTERN.test(chave) && !chave.split("/").some(parte => {
    const segmento = parte.trim();
    return !segmento || segmento === "." || segmento === "..";
  });
}

async function calcularUsoBucket(bucket) {
  let cursor;
  let bytes = 0;
  let objetos = 0;
  do {
    const pagina = await bucket.list({ limit: 1000, ...(cursor ? { cursor } : {}) });
    for (const objeto of pagina.objects || []) {
      bytes += Number(objeto.size) || 0;
      objetos++;
    }
    cursor = pagina.truncated ? pagina.cursor : undefined;
  } while (cursor);
  return { bytes, objetos };
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (!cors) return new Response("Origem não permitida.", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/admin/storage-usage") {
      const auth = await validarAdmin(request, env);
      if (!auth.ok) return responseJson({ error: auth.error }, auth.status, cors);
      try {
        const [publico, privado] = await Promise.all([
          calcularUsoBucket(env.IMOVEIS),
          calcularUsoBucket(env.IMOVEIS_PRIVATE)
        ]);
        return responseJson({
          bytes: publico.bytes + privado.bytes,
          objects: publico.objetos + privado.objetos,
          buckets: { imoveis: publico, imoveisPrivado: privado },
          limitBytes: 10_000_000_000,
          checkedAt: new Date().toISOString()
        }, 200, cors);
      } catch (error) {
        console.error("Falha ao consultar uso do R2:", error);
        return responseJson({ error: "Não foi possível consultar o uso do armazenamento R2." }, 500, cors);
      }
    }

    if (url.pathname.startsWith("/private-objects/")) {
      const auth = await validarAdmin(request, env);
      if (!auth.ok) return responseJson({ error: auth.error }, auth.status, cors);
      let chave;
      try { chave = decodeURIComponent(url.pathname.slice("/private-objects/".length)); }
      catch { return responseJson({ error: "Caminho de arquivo inválido." }, 400, cors); }
      if (!validarChave(chave)) return responseJson({ error: "Caminho de arquivo inválido." }, 400, cors);

      if (request.method === "PUT") {
        const tamanhoDeclarado = request.headers.get("Content-Length");
        if (tamanhoDeclarado && Number(tamanhoDeclarado) > MAX_UPLOAD_BYTES) return responseJson({ error: "O arquivo deve ter até 50 MB." }, 413, cors);
        const arquivo = await request.arrayBuffer();
        if (!arquivo.byteLength || arquivo.byteLength > MAX_UPLOAD_BYTES) return responseJson({ error: "Arquivo vazio ou maior que 50 MB." }, arquivo.byteLength ? 413 : 400, cors);
        await env.IMOVEIS_PRIVATE.put(chave, arquivo, { httpMetadata: { contentType: request.headers.get("Content-Type") || "image/jpeg" } });
        return responseJson({ ok: true, key: chave }, 201, cors);
      }

      if (request.method === "GET") {
        const objeto = await env.IMOVEIS_PRIVATE.get(chave);
        if (!objeto) return responseJson({ error: "Foto não encontrada." }, 404, cors);
        return new Response(objeto.body, { headers: { ...cors, "Content-Type": objeto.httpMetadata?.contentType || "image/jpeg", "Cache-Control": "private, no-store" } });
      }

      if (request.method === "DELETE") {
        await env.IMOVEIS_PRIVATE.delete(chave);
        return responseJson({ ok: true, deleted: 1 }, 200, cors);
      }
    }

    if (request.method === "PUT" && url.pathname.startsWith("/objects/")) {
      const auth = await validarAdmin(request, env);
      if (!auth.ok) return responseJson({ error: auth.error }, auth.status, cors);
      let chave;
      try { chave = decodeURIComponent(url.pathname.slice("/objects/".length)); }
      catch { return responseJson({ error: "Caminho de arquivo inválido." }, 400, cors); }
      if (!validarChave(chave)) return responseJson({ error: "Caminho de arquivo inválido." }, 400, cors);
      const tamanhoDeclarado = request.headers.get("Content-Length");
      if (tamanhoDeclarado && Number(tamanhoDeclarado) > MAX_UPLOAD_BYTES) {
        return responseJson({ error: "O arquivo deve ter até 50 MB." }, 413, cors);
      }
      if (!request.body) return responseJson({ error: "Arquivo vazio." }, 400, cors);
      // Leia o corpo limitado em memória para que o R2 receba um objeto com
      // tamanho conhecido. Um ReadableStream sem Content-Length pode falhar
      // durante o put e o navegador só exibir "Failed to fetch" por CORS.
      let arquivo;
      try {
        arquivo = await request.arrayBuffer();
      } catch (error) {
        console.error("Falha ao ler o arquivo enviado:", error);
        return responseJson({ error: "Não foi possível ler o arquivo enviado." }, 400, cors);
      }
      if (!arquivo.byteLength) return responseJson({ error: "Arquivo vazio." }, 400, cors);
      if (arquivo.byteLength > MAX_UPLOAD_BYTES) {
        return responseJson({ error: "O arquivo deve ter até 50 MB." }, 413, cors);
      }
      try {
        await env.IMOVEIS.put(chave, arquivo, {
          httpMetadata: { contentType: request.headers.get("Content-Type") || "application/octet-stream" },
          customMetadata: { uploadedAt: new Date().toISOString() }
        });
      } catch (error) {
        console.error("Falha ao gravar objeto no R2:", error);
        return responseJson({ error: "O Cloudflare não conseguiu gravar o arquivo no R2." }, 500, cors);
      }
      return responseJson({ ok: true, key: chave }, 201, cors);
    }

    if (request.method === "DELETE" && url.pathname === "/objects") {
      const auth = await validarAdmin(request, env);
      if (!auth.ok) return responseJson({ error: auth.error }, auth.status, cors);
      let body;
      try { body = await request.json(); } catch { return responseJson({ error: "Lista de arquivos inválida." }, 400, cors); }
      const keys = Array.isArray(body?.keys) ? body.keys : [];
      if (!keys.length || keys.length > 100 || keys.some(key => !validarChave(key))) {
        return responseJson({ error: "Lista de arquivos inválida." }, 400, cors);
      }
      await Promise.all(keys.map(key => env.IMOVEIS.delete(key)));
      return responseJson({ ok: true, deleted: keys.length }, 200, cors);
    }

    return responseJson({ error: "Rota não encontrada." }, 404, cors);
  }
};
