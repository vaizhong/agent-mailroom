# Agent Mailroom

[Sitio web](https://agent-mailroom-site.goodyueding.workers.dev/es.html) · [简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [Apache 2.0](LICENSE)

Reúne Gmail, Outlook, QQ Mail, NetEase 163 y las cuentas de tu dominio en una bandeja de entrada de código abierto que puedes alojar en tu propia cuenta de Cloudflare. Asigna un agente de IA a cada buzón, transfiere tareas y revisa los borradores antes de enviarlos.

![Bandeja unificada con el buzón de origen y el agente responsable](apps/site/assets/screens/es/mailbox.png)

## V2.6 · Colaboración por correo (versión candidata)

Ejecuta `node setup.mjs demo:trusted`, abre [la demo local](http://127.0.0.1:8826/) e inicia sesión con `.mailroom/preview-v26/admin-token`. Revisa el pedido 4111. Compara el último mensaje con el borrador, corrige el texto y consulta los cambios antes de aprobarlo. El envío es simulado. Puedes filtrar las conversaciones pendientes de respuesta y registrar las respuestas enviadas desde otro cliente.

Haz una copia de seguridad de D1 y prueba las migraciones 0010 y 0011 en una copia de V2.5. Gmail se limita por defecto al uso humano, incluso para agentes autorizados previamente. El acceso temporal usa otro cliente de Google MCP y permite crear borradores con autorización adicional. El envío se realiza en Gmail. [Guía de revisión](docs/trusted-collaboration.md) · [Configuración de Google](docs/google.md)

## Probar la demo

Instala Git y Node.js 22.18 o una versión posterior. Ejecuta estos comandos en una terminal. La primera vez se instalarán también las dependencias del proyecto.

```sh
git clone https://github.com/vaizhong/agent-mailroom.git
cd agent-mailroom
node setup.mjs demo:unified
```

1. Abre la [demo local](http://127.0.0.1:8804/). Elige **Español** arriba a la derecha e inicia sesión con el contenido del archivo `.mailroom/preview-v24/admin-token`.
2. Busca `1056`. El mismo pedido tiene una solicitud de cambio de entrega y otra de factura en buzones distintos. Abre el mensaje sobre la entrega y pulsa **Transferir** debajo del texto para cambiar de responsable.
3. En **Aprobaciones**, abre un borrador y comprueba el destinatario y el texto. La demo simula el envío y solo permite cuentas de ejemplo.

Puedes cambiar de idioma desde la barra lateral o desde **Más** en el móvil. La elección se guarda en el navegador. Los mensajes, las etiquetas y los nombres de los agentes conservan su texto original.

## Conectar un agente

En **Agentes → Nuevo agente**, concede acceso solo a `support@example.test`. Elige **Solo cabeceras** para consultar asuntos o **Cabeceras y texto** si quieres que el agente resuma el contenido. Guarda la clave del agente cuando aparezca en pantalla.

En el equipo que ejecuta el cliente MCP, abre una terminal en el directorio del proyecto y ejecuta `node setup.mjs connect`. Introduce la URL y la clave del agente. Añade la configuración generada a tu cliente MCP. Nunca compartas el token de administrador con el agente.

## Conectar una cuenta real

Sigue la [guía de despliegue en inglés](README.en.md#deploy) para crear un Worker y una base de datos D1 en tu cuenta de Cloudflare. Configura una clave independiente `MAILROOM_SOURCE_KEY` para las conexiones. Comprueba la configuración en **Gestionar → Diagnóstico** y selecciona **Conectar buzón**.

Gmail y Outlook usan OAuth. QQ Mail y NetEase 163 requieren un código de autorización para IMAP. La importación es de solo lectura. Marcar como leído o archivar en Mailroom no cambia el buzón de origen. Los mensajes importados no activan respuestas automáticas ni webhooks.

[Conexiones y sincronización en chino](docs/sources.md) · [MCP, REST, SDK y CLI en chino](docs/integration.md) · [Contribuir a las traducciones en inglés](apps/site/README.md#contributing-translations)
