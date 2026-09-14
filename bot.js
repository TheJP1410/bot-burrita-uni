// ============================================================
//  BOT FRANCOTIRADOR UNI - Automatizador de Google Forms
//  Autor: Jean Paul Tomas Beltran Mendoza
//  Descripción: Abre Chrome, espera a que un Google Form se
//  abra, lo llena automáticamente y envía. Notifica por Discord.
//  Diseñado para correr con Task Scheduler + hibernación.
// ============================================================

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// ---- Cargar configuración ----
const configPath = path.join(__dirname, 'config.json');
if (!fs.existsSync(configPath)) {
  console.error('❌ No se encontró config.json. Crea el archivo con tus datos.');
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

// Directorio para el perfil temporal del bot (no colisiona con Chrome abierto)
const BOT_PROFILE_DIR = path.join(__dirname, '.bot-chrome-profile');

// Archivo de log con timestamp
const LOG_FILE = path.join(__dirname, 'bot-log.txt');

// ---- Utilidades ----

/** Escribe en el log con timestamp */
function log(msg) {
  const line = `[${timeStr()}] ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch { /* ignorar */ }
}

/** Formato de tiempo legible */
function timeStr() {
  return new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' });
}

/** Verifica si el perfil del bot ya tiene sesión activa */
function checkBotProfile() {
  const destDefault = path.join(BOT_PROFILE_DIR, 'Default');
  const cookiesFile = path.join(destDefault, 'Cookies');

  if (!fs.existsSync(destDefault)) {
    fs.mkdirSync(destDefault, { recursive: true });
  }

  const hasSession = fs.existsSync(cookiesFile);
  if (!hasSession) {
    log('⚠️  El perfil del bot NO tiene sesión de Google.');
    log('   Se intentará relogin automático si la sesión está expirada.');
  } else {
    log('✅ Perfil del bot encontrado con sesión existente.');
  }
  return hasSession;
}

/**
 * Detecta si Google redirigió a la pantalla de login.
 * Si es así, notifica por Discord y espera hasta que el usuario
 * inicie sesión manualmente (máx. 10 minutos).
 */
async function waitForLoginIfNeeded(page, context) {
  const url = page.url();
  const isLoginPage =
    url.includes('accounts.google.com') ||
    url.includes('login.microsoftonline.com') ||
    url.includes('/ServiceLogin') ||
    url.includes('signin/oauth');

  if (!isLoginPage) return null; // Todo bien, no hay que loguearse

  log('🔐 Sesión expirada: Google redirigió a login.');
  log('   Abriendo Chrome visible para que puedas iniciar sesión...');

  // Notificar por Discord
  await notifyDiscord([
    '🔐 **SESIÓN EXPIRADA - Acción requerida**',
    'Google cerró tu sesión universitaria.',
    '👉 **Abre la laptop y haz login en Chrome** (ya está abierto)',
    'El bot esperará hasta 10 minutos y luego continuará solo.',
    `⏰ ${timeStr()}`
  ].join('\n'));

  // Navegar a accounts.google.com para facilitar el login
  try {
    await page.goto('https://accounts.google.com', { timeout: 15000 });
  } catch { /* ignorar */ }

  log('⏳ Esperando que inicies sesión... (máx. 10 minutos)');
  log('   El bot continuará automáticamente cuando detecte que ya estás logueado.');

  const maxLoginWaitMs = 10 * 60 * 1000; // 10 minutos
  const loginStart = Date.now();

  while (Date.now() - loginStart < maxLoginWaitMs) {
    await page.waitForTimeout(3000);
    const currentUrl = page.url();
    const stillOnLogin =
      currentUrl.includes('accounts.google.com') ||
      currentUrl.includes('login.microsoftonline.com') ||
      currentUrl.includes('/ServiceLogin') ||
      currentUrl.includes('signin/oauth');

    if (!stillOnLogin) {
      log('✅ Login detectado. Continuando con el formulario...');
      await notifyDiscord(`✅ **Login exitoso** - Bot retomando...\n⏰ ${timeStr()}`);
      return true;
    }

    const elapsed = Math.round((Date.now() - loginStart) / 1000);
    process.stdout.write(`\r   ⏳ Esperando login... ${elapsed}s / 600s   `);
  }

  // Timeout de login
  log('❌ Timeout esperando login. El bot no pudo continuar.');
  await notifyDiscord(`❌ **Timeout de login** - No se detectó sesión en 10 minutos.\n⏰ ${timeStr()}`);
  return false; // Falló el login
}

/** Envía un mensaje a Discord vía webhook */
async function notifyDiscord(message) {
  if (!config.discordWebhookUrl || config.discordWebhookUrl === 'PEGAR_TU_WEBHOOK_AQUI') {
    log('⚠️  Discord webhook no configurado. Saltando notificación.');
    return;
  }

  try {
    const response = await fetch(config.discordWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: '🤖 Bot UNI',
        content: message
      })
    });

    if (response.ok) {
      log('✅ Notificación enviada a Discord.');
    } else {
      log(`❌ Error al enviar a Discord: ${response.status} ${response.statusText}`);
    }
  } catch (err) {
    log(`❌ Error de red al enviar a Discord: ${err.message}`);
  }
}

/**
 * Llena un campo de texto buscando por el título de la pregunta.
 * FUNCIONA SIN IMPORTAR EL ORDEN de las preguntas en el formulario,
 * porque busca por el texto del label, no por posición.
 */
async function fillTextField(page, questionText, value) {
  log(`   📝 Llenando "${questionText}" → "${value}"`);
  // Google Forms envuelve cada pregunta en un div con role="listitem"
  const questionBlock = page.locator('div[role="listitem"]')
    .filter({ hasText: questionText });

  // Dentro del bloque, buscar el input o textarea
  const input = questionBlock.locator('input[type="text"], input[type="number"], textarea').first();
  await input.waitFor({ state: 'visible', timeout: 10000 });
  await input.click();
  await page.waitForTimeout(100);
  await input.pressSequentially(value, { delay: 20 }); // Simula tecleo humano para que Forms lo detecte
}

/**
 * Selecciona una opción en un dropdown de Google Forms.
 * También funciona sin importar la posición de la pregunta.
 */
async function selectDropdown(page, questionText, optionText) {
  log(`   📝 Seleccionando "${questionText}" → "${optionText}"`);
  const questionBlock = page.locator('div[role="listitem"]')
    .filter({ hasText: questionText });

  // Click en el dropdown para abrirlo
  const dropdown = questionBlock.locator('div[role="listbox"]');
  await dropdown.waitFor({ state: 'visible', timeout: 10000 });
  await dropdown.click();

  // Esperar animación de despliegue de Google Forms
  await page.waitForTimeout(500);

  // Esperar a que las opciones aparezcan y seleccionar
  // Usamos getByRole para evitar strict mode violation con duplicados ocultos de Google Forms
  const option = page.getByRole('option', { name: optionText, exact: true });
  await option.waitFor({ state: 'visible', timeout: 5000 });
  await option.click();
  await page.waitForTimeout(200);
}

/**
 * Selecciona un radio button de Google Forms.
 * También funciona sin importar la posición de la pregunta.
 */
async function selectRadioButton(page, questionText, optionText) {
  log(`   📝 Seleccionando radio "${questionText}" → "${optionText}"`);
  const questionBlock = page.locator('div[role="listitem"]')
    .filter({ hasText: new RegExp(questionText, 'i') });

  const option = questionBlock.getByRole('radio', { name: optionText, exact: true });
  await option.waitFor({ state: 'visible', timeout: 5000 });
  await option.click();
  await page.waitForTimeout(200);
}

/** Lanza Chrome con perfil separado (no colisiona con Chrome abierto) */
async function launchChrome(headless = false) {
  const context = await chromium.launchPersistentContext(BOT_PROFILE_DIR, {
    headless: headless,
    executablePath: config.chromePath,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--start-maximized',
      '--no-first-run',
      '--no-default-browser-check'
    ],
    viewport: null
  });

  return context;
}

/**
 * Pone la laptop en SUSPENSIÓN (Sleep) después de un delay.
 * Usamos suspensión (no hibernación ni apagado) porque:
 * - Wake Timers SOLO funcionan desde suspensión
 * - Así el ciclo se repite automáticamente cada día:
 *   Sleep → Wake 6:58 PM → Bot → Sleep → Wake 6:58 PM → ...
 */
function sleepPC(delaySec) {
  log(`💤 La laptop entrará en suspensión en ${delaySec} segundos...`);
  // Programar la suspensión después del delay
  setTimeout(() => {
    try {
      // rundll32 powrprof.dll,SetSuspendState 0,1,0
      // Params: 0=sleep (no hibernate), 1=force, 0=no wake events disable
      execSync('rundll32.exe powrprof.dll,SetSuspendState 0,1,0');
    } catch (err) {
      // Fallback: usar shutdown /h (hibernar) si sleep falla
      try {
        execSync('shutdown /h');
      } catch (err2) {
        console.error(`❌ Error al suspender: ${err2.message}`);
      }
    }
  }, delaySec * 1000);
}

// ============================================================
//  MAIN - Flujo principal del bot
// ============================================================
(async () => {
  console.log('');
  console.log('╔══════════════════════════════════════════════════╗');
  console.log('║     🎯 BOT FRANCOTIRADOR UNI - v1.1             ║');
  console.log('║     Automatizador de Google Forms                ║');
  console.log('║     Lista Puente Piedra - UNI                    ║');
  console.log('╚══════════════════════════════════════════════════╝');
  console.log('');
  log(`⏰ Iniciado: ${timeStr()}`);
  log(`🌐 URL: ${config.formUrl}`);
  log(`👤 ${config.formData.nombres} ${config.formData.apellidos}`);
  log(`💤 Auto-apagado: ${config.autoShutdownAfterSuccess ? 'SÍ' : 'NO'}`);
  console.log('');

  // ---- MODO LOGIN (primera vez) ----
  if (process.argv.includes('--login')) {
    log('🔐 MODO LOGIN: Abriendo Chrome para que inicies sesión...');
    console.log('');
    console.log('   👉 INSTRUCCIONES:');
    console.log('   1. Se abrirá Chrome con un perfil limpio');
    console.log('   2. Ve a accounts.google.com e inicia sesión con jean.beltran.m@uni.pe');
    console.log('   3. Una vez logueado, cierra Chrome normalmente');
    console.log('   4. ¡Listo! El bot recordará tu sesión para siempre');
    console.log('');
    try {
      const context = await launchChrome();
      const loginPage = context.pages()[0] || await context.newPage();
      await loginPage.goto('https://accounts.google.com');
      log('⏳ Esperando a que cierres Chrome después de iniciar sesión...');
      await context.waitForEvent('close', { timeout: 0 }).catch(() => {});
      console.log('');
      log('✅ ¡Sesión guardada! Ahora puedes ejecutar: node bot.js');
    } catch (err) {
      log(`❌ Error: ${err.message}`);
    }
    process.exit(0);
  }

  // ---- MODO TEST ----
  if (process.argv.includes('--test')) {
    log('🧪 MODO TEST: Solo verificando que Chrome se abre correctamente...');
    try {
      const context = await launchChrome();
      const testPage = context.pages()[0] || await context.newPage();
      await testPage.goto(config.formUrl);
      log('✅ Chrome se abrió correctamente. Verificando formulario...');

      // Verificar si se ve el texto de formulario cerrado
      await testPage.waitForTimeout(3000);
      const closedEN = await testPage.getByText('This form is no longer accepting responses').isVisible().catch(() => false);
      const closedES = await testPage.getByText('Ya no se aceptan respuestas').isVisible().catch(() => false);

      if (closedEN || closedES) {
        log('🔒 Formulario está CERRADO (correcto, se detecta bien).');
      } else {
        log('🟢 Formulario parece estar ABIERTO (o no se detectó el texto de cerrado).');
      }

      log('   Cerrando en 5 segundos...');
      await testPage.waitForTimeout(5000);
      await context.close();
      log('✅ Test completado exitosamente.');
    } catch (err) {
      log(`❌ Error al abrir Chrome: ${err.message}`);
    }
    process.exit(0);
  }

  // ---- MODO TEST DISCORD ----
  if (process.argv.includes('--test-discord')) {
    log('🧪 MODO TEST DISCORD: Enviando mensaje de prueba...');
    await notifyDiscord('🧪 **Test de Discord** - Si ves este mensaje, el webhook funciona correctamente! 🎉');
    process.exit(0);
  }

  // ============================================================
  //  FASE 0: Notificar que la laptop se encendió
  // ============================================================
  log('━━━ FASE 0: Laptop encendida ━━━');
  await notifyDiscord([
    '🟢 **Laptop ENCENDIDA**',
    `⏰ ${timeStr()}`,
    '🎯 Iniciando Bot Francotirador UNI...',
    '📋 Próximo paso: abrir Chrome y monitorear formulario'
  ].join('\n'));

  // ============================================================
  //  FASE 1: Inicialización - Abrir Chrome
  // ============================================================
  log('━━━ FASE 1: Abriendo Chrome ━━━');
  let context;
  let page;

  try {
    context = await launchChrome();
    page = context.pages()[0] || await context.newPage();
    checkBotProfile();
    log('✅ Chrome abierto con perfil del bot.');
  } catch (err) {
    log(`❌ Error al abrir Chrome: ${err.message}`);
    await notifyDiscord(`❌ **Error al abrir Chrome**\n\`\`\`${err.message}\`\`\`\n⏰ ${timeStr()}`);
    if (config.autoShutdownAfterSuccess) {
      shutdownPC(config.shutdownDelaySeconds);
    }
    process.exit(1);
  }

  try {
    // Navegar al formulario
    log('🌐 Navegando al formulario...');
    await page.goto(config.formUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    log('✅ Página cargada.');

    // ---- Verificar sesión: si Google redirigió a login, esperar ----
    const didRelogin = await waitForLoginIfNeeded(page, context);
    if (didRelogin === false) {
      // Login falló por timeout, abortar
      log('❌ Abortando: no se pudo iniciar sesión en el tiempo límite.');
      await context.close();
      if (config.autoShutdownAfterSuccess) sleepPC(config.shutdownDelaySeconds || 60);
      process.exit(1);
    }
    if (didRelogin === true) {
      // Volver a navegar al formulario después del login
      log('🌐 Redirigiendo al formulario tras login...');
      await page.goto(config.formUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      log('✅ Formulario cargado después del login.');
    }

    // ============================================================
    //  FASE 2: Bucle Francotirador - Recargar hasta que abra
    // ============================================================
    console.log('');
    log('━━━ FASE 2: Bucle Francotirador ━━━');
    log('🔍 Monitoreando formulario. Recargando cada segundo...');
    log('   El formulario se habilita manualmente ~7:00 PM (máx 7:00:10)');

    let isClosed = true;
    const startTime = Date.now();
    const maxWaitMs = config.maxWaitMinutes * 60 * 1000;
    let reloadCount = 0;

    while (isClosed) {
      // Verificar timeout
      const elapsed = Date.now() - startTime;
      if (elapsed > maxWaitMs) {
        const msg = `⚠️ **TIMEOUT**: El formulario no se abrió después de ${config.maxWaitMinutes} minutos.`;
        log(`❌ ${msg}`);
        await notifyDiscord(`${msg}\n⏰ ${timeStr()}`);
        await context.close();
        if (config.autoShutdownAfterSuccess) {
          await notifyDiscord(`💤 **Laptop se apagará** en ${config.shutdownDelaySeconds}s (timeout)\n⏰ ${timeStr()}`);
          shutdownPC(config.shutdownDelaySeconds);
        }
        process.exit(1);
      }

      // Buscar texto de formulario cerrado (en inglés y español)
      // El formulario de la UNI muestra en inglés: "This form is no longer accepting responses."
      const closedEN = await page.getByText('This form is no longer accepting responses').isVisible().catch(() => false);
      const closedES = await page.getByText('Ya no se aceptan respuestas').isVisible().catch(() => false);
      const closedES2 = await page.getByText('Este formulario ya no acepta respuestas').isVisible().catch(() => false);

      // También detectar si la URL dice "closedform"
      const currentUrl = page.url();
      const urlSaysClosed = currentUrl.includes('closedform');

      if (closedEN || closedES || closedES2 || urlSaysClosed) {
        reloadCount++;
        const elapsedSec = Math.round(elapsed / 1000);
        process.stdout.write(`\r   🔄 Recarga #${reloadCount} | Tiempo: ${elapsedSec}s | Formulario CERRADO...   `);
        await page.waitForTimeout(config.refreshIntervalMs);
        await page.reload({ waitUntil: 'domcontentloaded' });
      } else {
        // ¡El formulario se abrió!
        isClosed = false;
      }
    }

    console.log('');
    console.log('');
    log('🎉 ¡¡¡EL FORMULARIO SE ABRIÓ!!!');
    log(`   Recargas necesarias: ${reloadCount}`);
    log(`   Tiempo de espera: ${Math.round((Date.now() - startTime) / 1000)}s`);
    await notifyDiscord([
      '🟢 **¡FORMULARIO ABIERTO!** 🎯',
      `🔄 Recargas: ${reloadCount}`,
      `⏰ ${timeStr()}`,
      '📝 Procediendo a llenar campos...'
    ].join('\n'));

    // Pequeña pausa para que la página termine de cargar completamente
    await page.waitForTimeout(1500);

    // ============================================================
    //  FASE 3: Llenado del Formulario
    //  NOTA: Las preguntas pueden estar en CUALQUIER ORDEN.
    //  El bot busca cada campo por su texto/label, no por posición.
    //  Así funciona sin importar si "Nombres" está arriba o abajo.
    // ============================================================
    console.log('');
    log('━━━ FASE 3: Llenando el formulario ━━━');
    log('   (El orden de las preguntas no importa, se buscan por texto)');

    const { formData } = config;

    // Campo: Verificar y marcar casilla de correo si existe
    try {
      // Como es el único checkbox del formulario, tomamos el primero que aparezca
      const emailCheckbox = page.locator('div[role="checkbox"]').first();
      
      if (await emailCheckbox.isVisible({ timeout: 2000 })) {
        const isChecked = await emailCheckbox.getAttribute('aria-checked');
        if (isChecked === 'false') {
          log('   📧 Marcando casilla de registrar correo electrónico...');
          await emailCheckbox.click();
          await page.waitForTimeout(200);
        } else {
          log('   📧 Casilla de correo ya estaba marcada por defecto.');
        }
      }
    } catch (e) {
      // Ignorar si falla
    }

    // Campo: Sexo (Radio button)
    if (formData.sexo) {
      await selectRadioButton(page, 'Sexo', formData.sexo);
    }

    // Campo: Número de celular
    await fillTextField(page, 'Número de celular', formData.numeroCelular);

    // Campo: Apellidos (puede estar arriba o abajo)
    await fillTextField(page, 'Apellidos', formData.apellidos);

    // Campo: Facultad (DROPDOWN)
    await selectDropdown(page, 'Facultad', formData.facultad);

    // Campo: Código de alumno(a)
    await fillTextField(page, 'Código de alumno', formData.codigoAlumno);

    // Campo: Nombre(s) (puede estar arriba o abajo)
    // Usamos una expresión regular para que coincida con "Nombre(s)" o "Nombres"
    log(`   📝 Buscando campo de Nombres...`);
    const nameBlock = page.locator('div[role="listitem"]').filter({ hasText: /Nombre/i });
    const nameInput = nameBlock.locator('input[type="text"]').first();
    await nameInput.waitFor({ state: 'visible', timeout: 5000 });
    await nameInput.click();
    await nameInput.pressSequentially(formData.nombres, { delay: 20 });
    log(`   ✅ "Nombres" llenado → "${formData.nombres}"`);

    console.log('');
    log('✅ Todos los campos llenados correctamente.');

    // Pausa breve antes de enviar (velocidad es prioridad)
    await page.waitForTimeout(500);

    // ============================================================
    //  FASE 4: Enviar el formulario
    // ============================================================
    console.log('');
    log('━━━ FASE 4: Enviando formulario ━━━');

    // Buscar y hacer click en el botón "Enviar"
    const submitButton = page.locator('div[role="button"]').filter({ hasText: 'Enviar' });
    await submitButton.waitFor({ state: 'visible', timeout: 5000 });
    await submitButton.click();
    log('   📤 Click en "Enviar"...');

    // Esperar confirmación de envío exitoso
    await page.waitForTimeout(3000);

    // Verificar si hubo confirmación de envío
    const successText = await page.getByText('Se registró tu respuesta').isVisible().catch(() => false);
    const successTextEN = await page.getByText('Your response has been recorded').isVisible().catch(() => false);

    const formSent = successText || successTextEN;

    if (formSent) {
      console.log('');
      console.log('╔══════════════════════════════════════════════════╗');
      console.log('║   ✅ ¡¡FORMULARIO ENVIADO EXITOSAMENTE!!        ║');
      console.log('╚══════════════════════════════════════════════════╝');
      console.log('');
    } else {
      console.log('');
      log('⚠️  No se detectó el mensaje de confirmación.');
      log('   Puede que se haya enviado igualmente. Revisa el log.');
    }

    // ============================================================
    //  FASE 5: Notificación por Discord
    // ============================================================
    console.log('');
    log('━━━ FASE 5: Notificación ━━━');

    const totalTime = Math.round((Date.now() - startTime) / 1000);

    if (formSent) {
      await notifyDiscord([
        '✅ **¡FORMULARIO ENVIADO EXITOSAMENTE!** 🎉🎉🎉',
        '',
        `👤 **Alumno:** ${formData.nombres} ${formData.apellidos}`,
        `🏛️ **Facultad:** ${formData.facultad}`,
        `🔢 **Código:** ${formData.codigoAlumno}`,
        `📱 **Celular:** ${formData.numeroCelular}`,
        '',
        `🔄 **Recargas:** ${reloadCount}`,
        `⏱️ **Tiempo total:** ${totalTime}s`,
        `⏰ **Hora de envío:** ${timeStr()}`
      ].join('\n'));
    } else {
      await notifyDiscord([
        '⚠️ **Formulario enviado pero SIN confirmación visual**',
        'Puede que se haya enviado correctamente. Verifica manualmente.',
        `⏰ ${timeStr()}`
      ].join('\n'));
    }

    // Mantener Chrome abierto unos segundos para screenshot visual
    await page.waitForTimeout(5000);

  } catch (err) {
    console.error('');
    log(`❌ ERROR DURANTE LA EJECUCIÓN: ${err.message}`);
    log(`Stack: ${err.stack}`);

    await notifyDiscord([
      '❌ **ERROR en el Bot**',
      `\`\`\`${err.message}\`\`\``,
      `⏰ ${timeStr()}`
    ].join('\n'));
  } finally {
    // Siempre cerrar Chrome al finalizar
    try {
      await context.close();
      log('🔒 Chrome cerrado.');
    } catch { /* ignorar */ }

    // ============================================================
    //  FASE 6: Suspensión automática de la laptop
    //  (Usamos SUSPENSIÓN para que mañana se vuelva a despertar)
    // ============================================================
    if (config.autoShutdownAfterSuccess) {
      console.log('');
      log('━━━ FASE 6: Suspensión automática ━━━');
      const delaySec = config.shutdownDelaySeconds || 60;
      await notifyDiscord([
        `💤 **Laptop entrará en SUSPENSIÓN** en ${delaySec} segundos`,
        '_(Se despertará sola mañana a las 6:58 PM)_',
        `⏰ ${timeStr()}`
      ].join('\n'));
      sleepPC(delaySec);
    }

    console.log('');
    log('👋 Bot finalizado.');
  }
})();
