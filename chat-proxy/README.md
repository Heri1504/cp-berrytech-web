# Proxy del asistente IA (Cloudflare Worker)

El sitio es estático (GitHub Pages), así que **no puede guardar secretos**.
Este Worker guarda la API key de Groq en Cloudflare y es el único que habla
con Groq. El widget del sitio (`js/chat-widget.js`) solo habla con el Worker.

## 1. Revocar la key anterior (urgente)

La key de Groq que estaba en `js/chat-widget.js` quedó publicada en el sitio
y en el historial de Git. Bórrala aunque ya no esté en el código:

1. Entra a https://console.groq.com/keys
2. Elimina la key anterior
3. Crea una nueva (esa es la que usarás abajo, **nunca** en el código)

## 2. Desplegar el Worker (gratis)

```bash
cd chat-proxy
npx wrangler login
npx wrangler secret put GROQ_API_KEY   # pega aquí la key NUEVA
npx wrangler deploy
```

Wrangler te mostrará una URL como
`https://cpberrytech-chat.TU-SUBDOMINIO.workers.dev`.

## 3. Conectar el sitio

En `js/chat-widget.js` pon esa URL en `CHAT_ENDPOINT`:

```js
const CHAT_ENDPOINT = 'https://cpberrytech-chat.TU-SUBDOMINIO.workers.dev';
```

Opcional, para mayor seguridad: en la meta `Content-Security-Policy` de
`index.html`, `precios.html` y `contacto.html`, cambia
`https://*.workers.dev` por tu URL exacta.

## Probar en local

Para probar desde `http://localhost:8080`, agrega ese origen como variable:

```bash
npx wrangler secret put EXTRA_ORIGIN   # http://localhost:8080
```

## Protecciones incluidas

- La key vive solo como secreto en Cloudflare.
- Solo acepta peticiones de `cpberrytech.com` / `www.cpberrytech.com`.
- El system prompt está en el servidor: el visitante no puede cambiarlo.
- Valida roles, cantidad y largo de los mensajes.
- Límite de 12 mensajes por minuto por IP (por instancia). Para un límite
  global, activa una regla de *Rate limiting* en el panel de Cloudflare.
- Pon también un **límite de gasto** en tu cuenta de Groq.
