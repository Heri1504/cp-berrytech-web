/**
 * agent.js — Agente IA para WhatsApp CP BerryTech
 * Stack: Node.js + Express + Anthropic SDK + Meta WhatsApp Business API
 *
 * Uso:
 *   1. Copia .env.example a .env y rellena los valores
 *   2. npm install
 *   3. node agent.js
 *   4. Exponer con ngrok: ngrok http 3000
 *   5. Configurar webhook en Meta Developers
 */

require('dotenv').config();
const express   = require('express');
const Anthropic  = require('@anthropic-ai/sdk');
const axios      = require('axios');
const crypto     = require('crypto');

const app       = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Guardamos el cuerpo crudo para verificar la firma de Meta (X-Hub-Signature-256)
app.use(express.json({
  limit: '100kb',
  verify: (req, _res, buf) => { req.rawBody = buf; }
}));

// ================================================
// CONFIGURACIÓN
// ================================================
const PORT             = process.env.PORT || 3000;
const VERIFY_TOKEN     = process.env.VERIFY_TOKEN;
const WHATSAPP_TOKEN   = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID  = process.env.PHONE_NUMBER_ID;
const APP_SECRET       = process.env.APP_SECRET;  // App Secret de Meta (firma de webhooks)
const ADMIN_PHONE      = process.env.ADMIN_PHONE; // Número del administrador para alertas
const CLAUDE_MODEL     = process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514';
const MAX_HISTORIAL    = 10;      // Últimos mensajes por número
const MAX_CHARS        = 2000;    // Largo máximo de un mensaje entrante
const MAX_CONTACTOS    = 2000;    // Números guardados en memoria como máximo
const TTL_MS           = 24 * 60 * 60 * 1000; // Olvidar conversaciones tras 24 h
const RATE_MAX         = 10;      // Mensajes por número por minuto

if (!VERIFY_TOKEN || !APP_SECRET) {
  console.error('❌ Faltan VERIFY_TOKEN o APP_SECRET en .env — el webhook no es seguro sin ellos.');
  process.exit(1);
}

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Memoria por número de teléfono: Map<numero, Array<{role, content}>>
const memoria    = new Map();
const ultimoUso  = new Map(); // numero → timestamp
const procesados = new Map(); // message.id → timestamp (Meta reintenta envíos)
const ritmo      = new Map(); // numero → [timestamps]

function limpiarMemoria() {
  const ahora = Date.now();
  for (const [num, t] of ultimoUso) {
    if (ahora - t > TTL_MS) { ultimoUso.delete(num); memoria.delete(num); ritmo.delete(num); }
  }
  for (const [id, t] of procesados) if (ahora - t > TTL_MS) procesados.delete(id);
  // Si aun así hay demasiados, borrar los más antiguos
  while (memoria.size > MAX_CONTACTOS) {
    const masViejo = ultimoUso.keys().next().value;
    ultimoUso.delete(masViejo); memoria.delete(masViejo); ritmo.delete(masViejo);
  }
}
setInterval(limpiarMemoria, 10 * 60 * 1000).unref();

function excedeRitmo(numero) {
  const ahora = Date.now();
  const lista = (ritmo.get(numero) || []).filter(t => ahora - t < 60_000);
  lista.push(ahora);
  ritmo.set(numero, lista);
  return lista.length > RATE_MAX;
}

function igualSeguro(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Verifica que la petición realmente viene de Meta
function firmaValida(req) {
  const firma = req.get('X-Hub-Signature-256') || '';
  if (!firma.startsWith('sha256=') || !req.rawBody) return false;
  const esperada = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(req.rawBody).digest('hex');
  return igualSeguro(firma, esperada);
}

// Ocultar parte del número en los logs (privacidad)
const enmascarar = n => String(n).replace(/\d(?=\d{4})/g, '*');

// ================================================
// SYSTEM PROMPT DEL AGENTE
// ================================================
const SYSTEM_PROMPT = `Eres el asistente de CP BerryTech por WhatsApp. Atiendes
productores agrícolas en Colima y estados cercanos.
Sé conciso (máx 3 párrafos), usa emojis con moderación 🌱✅,
termina siempre con una pregunta o acción clara.
Hay DOS PLANES, ambos pago único POR HUERTA O RANCHO:
PLAN LOCAL $35,682 MXN (anticipo $17,841 MXN al firmar) — una huerta, sin internet.
PLAN HÍBRIDA $50,682 MXN (anticipo $25,341 MXN al firmar) — todo lo de Local + panel remoto para varias huertas.
Ambos incluyen sensores IoT (humedad/temperatura, hasta 5 sectores).
Mantenimiento: $1,200 MXN/mes desde el 2° mes.
Cuando alguien quiera cotización, pregunta: nombre del rancho,
número de empleados, cuántas huertas tienen y si quieren demo.

El sistema incluye:
- PC servidor instalada y configurada
- Tablet 8" con pantalla de checador (modo quiosco)
- Lector RFID con 30 tarjetas/llaveros para empleados
- Mini router TP-Link (red local privada sin internet)
- Sensores IoT instalados y configurados (hasta 5 sectores)
- Instalación presencial + capacitación hasta 4 horas
- Alta de todos los empleados en el sistema
- 1er mes de soporte gratis
- 11 módulos: asistencia RFID, nómina automática, tareas, pagos, control de cajas/cosecha, inventario, sectores, reportes, Excel, roles, personalización

Zona de servicio: Colima y estados cercanos.
Funciona sin internet (red local privada).
Correo: cpberrytech@gmail.com`;

// ================================================
// MENSAJES PREDEFINIDOS
// ================================================
function mensajeMenu() {
  return `Hola 👋 Soy el asistente de *CP BerryTech*.
Sistema de gestión para ranchos y huertas 🌱

¿En qué te puedo ayudar?
1️⃣ Ver el sistema en acción
2️⃣ Conocer el precio
3️⃣ Hablar con un asesor`;
}

function mensajePrecio() {
  return `💰 *Planes CP BerryTech* (pago único por huerta)

🏡 *Plan Local — $35,682 MXN*
Anticipo: $17,841 MXN al firmar
Para una huerta · Sin internet · Sensores IoT incluidos

🌐 *Plan Híbrida — $50,682 MXN*
Anticipo: $25,341 MXN al firmar
Todo lo de Local + panel remoto para varias huertas

✅ Ambos incluyen: PC servidor, tablet RFID, red local sin internet, sensores IoT (5 sectores), 30 tarjetas, instalación presencial, capacitación y 1er mes de soporte gratis.
📱 11 módulos: asistencia, nómina, tareas, pagos, cosecha, inventario, reportes, Excel y más.
🔧 Mantenimiento: $1,200 MXN/mes desde el 2° mes.

¿Cuántas huertas tienes? Te ayudo a elegir el plan ideal 🌱`;
}

function mensajeDemo() {
  return `🎯 *Demo presencial en tu rancho*

Con gusto hacemos una visita para mostrarte cómo funciona el sistema en tu operación real.

La instalación completa (incluyendo la demo) tarda un día y tu equipo queda capacitado ese mismo día.

¿Me puedes decir en qué municipio o zona está tu rancho para coordinar la visita? 📍`;
}

function mensajeAsesor() {
  return `👨‍💼 *Atención personalizada*

Voy a notificar a nuestro equipo para que se contacte contigo directamente.

También puedes escribirnos al correo: cpberrytech@gmail.com

¿Hay algo más en lo que pueda ayudarte mientras tanto? 🌱`;
}

function mensajeBienvenida() {
  return `Hola 👋 Bienvenido a *CP BerryTech* — tecnología al servicio del campo 🌱

¿Tienes un rancho o huerta y quieres ordenar tu operación? Estoy aquí para ayudarte.

Puedes preguntarme lo que quieras sobre el sistema, o escribe *menú* para ver las opciones disponibles.`;
}

// ================================================
// DETECTOR DE COMANDOS
// ================================================
function detectarComando(texto) {
  const t = texto.toLowerCase().trim()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // quitar acentos
    .replace(/[^a-z0-9ñ\s]/g, ' ')                     // quitar signos y emojis
    .replace(/\s+/g, ' ').trim();
  if (!t) return null;

  // Opciones del menú: solo si el mensaje es exactamente el número
  if (t === '1') return 'demo';
  if (t === '2') return 'precio';
  if (t === '3') return 'asesor';

  // Coincidencia por palabra o frase completa (evita "hielo" → "hi", "personal" → "persona")
  const frase = ` ${t} `;
  const tiene = lista => lista.some(c => frase.includes(` ${c} `));

  if (tiene(['precio','precios','costo','costos','cuanto cuesta','cuanto vale','cuanto sale','cotizacion'])) return 'precio';
  if (tiene(['demo','demostracion','ver sistema','ver el sistema'])) return 'demo';
  if (tiene(['asesor','humano','vendedor','contacto','hablar con alguien','hablar con una persona'])) return 'asesor';

  // Saludo o menú solo si el mensaje es corto (si trae una pregunta, que responda Claude)
  const saludos = ['hola','hi','inicio','menu','start','buenas','buenos dias','buenas tardes','buenas noches'];
  if (t.split(' ').length <= 3 && tiene(saludos)) return 'menu';

  return null;
}

// ================================================
// CLAUDE — Respuesta con contexto
// ================================================
async function obtenerRespuestaClaude(numero, textoUsuario) {
  // Obtener o crear historial del número
  if (!memoria.has(numero)) memoria.set(numero, []);
  const hist = memoria.get(numero);
  ultimoUso.delete(numero); ultimoUso.set(numero, Date.now()); // mover al final (más reciente)

  hist.push({ role: 'user', content: textoUsuario });

  // Mantener solo los últimos MAX_HISTORIAL mensajes
  if (hist.length > MAX_HISTORIAL) {
    hist.splice(0, hist.length - MAX_HISTORIAL);
  }

  const respuesta = await anthropic.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 600,
    system: SYSTEM_PROMPT,
    messages: hist
  });

  const textoBot = respuesta.content[0].text;
  hist.push({ role: 'assistant', content: textoBot });

  // Limpiar formato Markdown pesado para WhatsApp (convierte **bold** a *bold*)
  return textoBot.replace(/\*\*(.*?)\*\*/g, '*$1*');
}

// ================================================
// ENVIAR MENSAJE WHATSAPP
// ================================================
async function enviarWhatsApp(numero, texto) {
  try {
    await axios.post(
      `https://graph.facebook.com/v18.0/${PHONE_NUMBER_ID}/messages`,
      {
        messaging_product: 'whatsapp',
        to: numero,
        type: 'text',
        text: { body: texto, preview_url: false }
      },
      {
        headers: {
          Authorization: `Bearer ${WHATSAPP_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );
  } catch (err) {
    console.error(`Error enviando a ${enmascarar(numero)}:`, err.response?.status || err.message);
  }
}

// Notificar al admin cuando alguien pide asesor
async function notificarAdmin(numeroDe, mensaje) {
  if (!ADMIN_PHONE) return;
  const aviso = `🔔 *Nuevo lead CP BerryTech*\n\nNúmero: +${numeroDe}\nMensaje: "${String(mensaje).slice(0, 500)}"\n\nResponde directo para conectar con el cliente.`;
  await enviarWhatsApp(ADMIN_PHONE, aviso);
}

// ================================================
// WEBHOOK — Verificación Meta (GET)
// ================================================
app.get('/webhook', (req, res) => {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && igualSeguro(token, VERIFY_TOKEN)) {
    console.log('✅ Webhook verificado por Meta');
    res.status(200).type('text/plain').send(String(challenge || ''));
  } else {
    console.warn('⚠️ Token de verificación incorrecto');
    res.sendStatus(403);
  }
});

// ================================================
// WEBHOOK — Recibir mensajes (POST)
// ================================================
app.post('/webhook', async (req, res) => {
  // Rechazar cualquier petición que no esté firmada por Meta
  if (!firmaValida(req)) {
    console.warn('⚠️ Firma de webhook inválida — petición rechazada');
    return res.sendStatus(401);
  }

  // Responder 200 inmediatamente a Meta (requerido)
  res.sendStatus(200);

  try {
    const body = req.body;
    if (body.object !== 'whatsapp_business_account') return;

    const entry   = body.entry?.[0];
    const changes = entry?.changes?.[0];
    const value   = changes?.value;

    // Ignorar si no hay mensajes (puede ser status update)
    const message = value?.messages?.[0];
    if (!message || message.type !== 'text') return;

    // Ignorar reintentos de Meta del mismo mensaje
    if (message.id) {
      if (procesados.has(message.id)) return;
      procesados.set(message.id, Date.now());
    }

    const numeroDe   = String(message.from || '');
    if (!/^\d{8,15}$/.test(numeroDe)) return;
    const textoCrudo = String(message.text?.body || '').trim().slice(0, MAX_CHARS);
    if (!textoCrudo) return;

    if (excedeRitmo(numeroDe)) {
      console.warn(`⏱️ Límite de mensajes excedido por ${enmascarar(numeroDe)}`);
      return;
    }

    console.log(`📩 Mensaje de ${enmascarar(numeroDe)} (${textoCrudo.length} caracteres)`);

    // Primer mensaje: bienvenida
    const esNuevo = !memoria.has(numeroDe);

    // Detectar comando especial
    const comando = detectarComando(textoCrudo);

    if (esNuevo && !comando) {
      await enviarWhatsApp(numeroDe, mensajeBienvenida());
      // Continuar y también responder con Claude
    }

    let respuesta;

    switch (comando) {
      case 'menu':
        respuesta = mensajeMenu();
        break;
      case 'precio':
        respuesta = mensajePrecio();
        break;
      case 'demo':
        respuesta = mensajeDemo();
        break;
      case 'asesor':
        respuesta = mensajeAsesor();
        await notificarAdmin(numeroDe, textoCrudo);
        break;
      default:
        // Sin comando: respuesta con Claude
        respuesta = await obtenerRespuestaClaude(numeroDe, textoCrudo);
    }

    await enviarWhatsApp(numeroDe, respuesta);
    console.log(`📤 Respuesta enviada a ${enmascarar(numeroDe)}`);

  } catch (err) {
    console.error('❌ Error procesando mensaje:', err.message);
  }
});

// ================================================
// RUTA DE SALUD (health check)
// ================================================
app.get('/', (req, res) => {
  res.json({ status: 'ok' });
});

// ================================================
// INICIAR SERVIDOR
// ================================================
app.listen(PORT, () => {
  console.log(`\n🌱 CP BerryTech WhatsApp Agent`);
  console.log(`   Servidor: http://localhost:${PORT}`);
  console.log(`   Webhook:  http://localhost:${PORT}/webhook`);
  console.log(`   Estado:   http://localhost:${PORT}/\n`);

  if (!process.env.ANTHROPIC_API_KEY) console.warn('⚠️  ANTHROPIC_API_KEY no configurada en .env');
  if (!process.env.WHATSAPP_TOKEN)    console.warn('⚠️  WHATSAPP_TOKEN no configurado en .env');
  if (!process.env.PHONE_NUMBER_ID)   console.warn('⚠️  PHONE_NUMBER_ID no configurado en .env');
});
