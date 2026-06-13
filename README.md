# Bot Francotirador UNI 🎯🤖

Un bot automatizado de alto rendimiento para llenar formularios de Google Forms al instante (diseñado para listas de asistencia, vacantes, o registros que se abren a una hora específica).

## Características principales
- **Bucle Francotirador (Sniper Loop):** El bot recarga constantemente la página (1 vez por segundo) hasta que el formulario se habilita, garantizando ser el primero en entrar.
- **Rellenado Inteligente:** Busca las preguntas por texto y no por posición, lo que significa que el formulario puede barajar el orden de las preguntas y el bot seguirá funcionando perfectamente.
- **Evasión de Antibots:** Utiliza Playwright para usar tu sesión real de Chrome, evitando los bloqueos o requerimientos de inicio de sesión de Google ("Esta sesión no es segura").
- **Suspensión Automática:** Incluye scripts para despertar la computadora de hibernación, ejecutar el bot y volver a suspenderla.
- **Notificaciones por Discord:** Te avisa en tu celular (vía Discord webhook) cuando la PC enciende, cuando logra enviar el formulario o si hubo algún error.

## Instalación

1. Clona el repositorio
2. Instala las dependencias:
   ```bash
   npm install
   ```
3. Renombra `config.example.json` a `config.json` y completa con tus datos.
4. Ejecuta el inicio de sesión por única vez:
   ```bash
   npm run login
   ```

## Uso manual

Para probar el bot manualmente:
```bash
npm start
```

Para probar que el Discord Webhook funciona:
```bash
npm run test-discord
```

## Programación Automática (Windows Task Scheduler)
Para configurar que el bot se ejecute de forma desatendida a una hora específica (por ejemplo, 6:58 PM) e incluso despierte tu computadora:

1. Ejecuta el archivo `setup-scheduler.bat` como Administrador.

*Nota: Para que el auto-despertar funcione, tu laptop debe estar conectada a la corriente y la configuración de energía de Windows debe tener habilitados los "Wake Timers".*

## Stack
- Node.js
- Playwright (Automatización Chromium)
