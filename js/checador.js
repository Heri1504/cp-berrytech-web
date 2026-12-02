// checador.js — pantalla de checador RFID (modo quiosco)
// =============================================
// CONFIGURACIÓN — Cambiar según la red del rancho
// =============================================
const SERVER_IP   = '192.168.1.1';  // IP del servidor local (cambiar según rancho)
const SERVER_PORT = 3000;
const SERVER_URL  = `http://${SERVER_IP}:${SERVER_PORT}`;
const DISPLAY_MS  = 4000;            // Milisegundos que se muestra la pantalla activa
const COOLDOWN_MS = 5000;            // Tiempo mínimo entre lecturas del mismo RFID

// =============================================
// RELOJ EN TIEMPO REAL
// =============================================
const diasSemana = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
const meses      = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];

function actualizarReloj() {
  const ahora  = new Date();
  const horas  = String(ahora.getHours()).padStart(2,'0');
  const mins   = String(ahora.getMinutes()).padStart(2,'0');
  const diaSem = diasSemana[ahora.getDay()];
  const dia    = ahora.getDate();
  const mes    = meses[ahora.getMonth()];
  const anio   = ahora.getFullYear();
  document.getElementById('clockTime').textContent = `${horas}:${mins}`;
  document.getElementById('clockDate').textContent = `${diaSem}, ${dia} de ${mes} de ${anio}`;
}
actualizarReloj();
setInterval(actualizarReloj, 1000);

// =============================================
// CAPTURA DE RFID
// =============================================
const rfidInput = document.getElementById('rfidInput');
let   rfidBuffer    = '';
const cooldownMap   = new Map(); // rfidCode → timestamp última lectura

// Mantener el foco en el campo oculto siempre
function mantenerFoco() { rfidInput.focus(); }
document.addEventListener('click',     mantenerFoco);
document.addEventListener('touchstart', mantenerFoco);
mantenerFoco();
setInterval(mantenerFoco, 3000); // Refuerzo cada 3 segundos

// Captura carácter a carácter (el lector envía como teclado)
rfidInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    // El lector RFID envía Enter al final del código
    const codigo = rfidBuffer.trim();
    rfidBuffer = '';
    rfidInput.value = '';
    if (codigo.length >= 4) procesarRFID(codigo);
  } else if (e.key.length === 1) {
    rfidBuffer += e.key;
  }
});

// Alternativa: captura por evento input (algunos lectores)
rfidInput.addEventListener('input', () => {
  const val = rfidInput.value;
  if (val.includes('\n') || val.includes('\r')) {
    const codigo = val.replace(/[\r\n]/g,'').trim();
    rfidInput.value = '';
    rfidBuffer = '';
    if (codigo.length >= 4) procesarRFID(codigo);
  }
});

// =============================================
// PROCESAR TARJETA RFID
// =============================================
let enMostrandoResultado = false;

async function procesarRFID(codigo) {
  // Evitar doble registro mientras se muestra resultado
  if (enMostrandoResultado) return;

  // Cooldown: ignorar misma tarjeta por COOLDOWN_MS
  const ahora = Date.now();
  if (cooldownMap.has(codigo)) {
    const diff = ahora - cooldownMap.get(codigo);
    if (diff < COOLDOWN_MS) return;
  }
  cooldownMap.set(codigo, ahora);

  try {
    const res  = await fetch(`${SERVER_URL}/checador?rfid=${encodeURIComponent(codigo)}`, { signal: AbortSignal.timeout(5000) });
    const data = await res.json();
    mostrarEmpleado(data);
  } catch (err) {
    // Si no hay servidor, mostrar demo con datos del código
    console.warn('Sin conexión al servidor, mostrando demo:', err.message);
    mostrarDemo(codigo);
  }
}

// =============================================
// MOSTRAR RESULTADO EN PANTALLA
// =============================================
function mostrarEmpleado(data) {
  const esSalida = data.estado === 'salida';

  // Actualizar elementos del DOM
  document.getElementById('bigCheck').textContent       = esSalida ? '✓' : '✓';
  document.getElementById('statusText').textContent     = esSalida ? 'Salida registrada' : 'Entrada registrada';
  document.getElementById('statusText').className       = 'status-text' + (esSalida ? ' salida' : '');
  document.getElementById('empAvatar').textContent      = data.foto_iniciales || data.nombre.substring(0,2).toUpperCase();
  document.getElementById('empAvatar').className        = 'avatar' + (esSalida ? ' salida' : '');
  document.getElementById('empName').textContent        = data.nombre;
  document.getElementById('empPuesto').textContent      = data.puesto || '—';
  document.getElementById('taskName').textContent       = data.tarea || 'Sin tarea asignada';
  document.getElementById('taskBlock').textContent      = data.bloque || '—';
  document.getElementById('regHora').textContent        = data.hora_entrada || horaActual();

  mostrarPantallaActiva();
}

function mostrarDemo(codigo) {
  // Pantalla de demo cuando no hay servidor conectado
  document.getElementById('bigCheck').textContent   = '✓';
  document.getElementById('statusText').textContent = 'Entrada registrada';
  document.getElementById('statusText').className   = 'status-text';
  document.getElementById('empAvatar').textContent  = '??';
  document.getElementById('empAvatar').className    = 'avatar';
  document.getElementById('empName').textContent    = `ID: ${codigo}`;
  document.getElementById('empPuesto').textContent  = 'Verificando…';
  document.getElementById('taskName').textContent   = 'Sin tarea asignada';
  document.getElementById('taskBlock').textContent  = 'Conectar servidor para ver tarea';
  document.getElementById('regHora').textContent    = horaActual();
  mostrarPantallaActiva();
}

function mostrarPantallaActiva() {
  enMostrandoResultado = true;
  const idleEl    = document.getElementById('idle');
  const activeEl  = document.getElementById('active');
  const progressEl = document.getElementById('progressBar');

  // Mostrar pantalla activa
  idleEl.classList.add('hidden');
  activeEl.classList.add('shown');

  // Barra de progreso de retorno
  progressEl.style.transition = 'none';
  progressEl.style.width = '0%';
  requestAnimationFrame(() => {
    progressEl.style.transition = `width ${DISPLAY_MS}ms linear`;
    progressEl.style.width = '100%';
  });

  // Regresar a inactivo después de DISPLAY_MS
  setTimeout(() => {
    activeEl.classList.remove('shown');
    idleEl.classList.remove('hidden');
    progressEl.style.width = '0%';
    progressEl.style.transition = 'none';
    enMostrandoResultado = false;
    mantenerFoco();
  }, DISPLAY_MS);
}

// =============================================
// UTILIDADES
// =============================================
function horaActual() {
  const ahora = new Date();
  const h  = String(ahora.getHours()).padStart(2,'0');
  const m  = String(ahora.getMinutes()).padStart(2,'0');
  const ampm = ahora.getHours() >= 12 ? 'PM' : 'AM';
  const h12  = ahora.getHours() % 12 || 12;
  return `${String(h12).padStart(2,'0')}:${m} ${ampm}`;
}

// Teclado físico: tecla Escape para reiniciar, F5 para recargar
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && enMostrandoResultado) {
    document.getElementById('active').classList.remove('shown');
    document.getElementById('idle').classList.remove('hidden');
    document.getElementById('progressBar').style.width = '0%';
    enMostrandoResultado = false;
    mantenerFoco();
  }
});

// Prevenir menú contextual en modo quiosco
document.addEventListener('contextmenu', e => e.preventDefault());
