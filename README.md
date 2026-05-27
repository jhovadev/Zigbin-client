# Zigbin Client - Arquitectura y Funcionamiento

Este repositorio contiene la interfaz de usuario para Zigbin, una plataforma segura, ligera y efimera para almacenar y compartir bloques de codigo. La aplicacion esta construida utilizando Svelte 5 y SvelteKit.

---

## Arquitectura General

El cliente de Zigbin opera como una aplicacion web de una sola pagina (SPA) o pre-renderizada segun el adaptador de SvelteKit, comunicandose mediante llamadas HTTP REST con un servidor backend desarrollado en Zig y respaldado por SQLite.

### 1. Sistema de Rutas y Navegacion (SvelteKit)
En lugar de interfaces basadas en modales o pestañas virtuales, la navegacion esta dividida en dos paginas fisicas independientes que comparten un diseño base:

- **Pagina Principal (`/`)**: Formulario principal de creacion de notas. Permite ingresar el contenido, configurar parametros de metadatos (nombre de archivo, contraseña, duracion de expiracion, retardo de disponibilidad) y envia los datos al endpoint de creacion.
- **Pagina de Visualizacion (`/view`)**: Interfaz dedicada para recuperar y mostrar notas. Si se proporciona un identificador en los parametros de busqueda (por ejemplo, `/view?id=identificador`), el cliente intenta descargar e inicializar la nota de forma automatica. Tambien maneja las solicitudes de desencriptacion si la nota cuenta con contraseña.

### 2. Estructura de Rutas y Endpoints
La interfaz interactua con las siguientes rutas de la API expuestas por el servidor:

- **Creacion**: Envia solicitudes HTTP POST a `/api/create` con el cuerpo de la nota cifrada o en texto plano junto con los metadatos de expiracion.
- **Recuperacion**: Realiza peticiones HTTP GET a `/api/get/[id]` (y opcionalmente envia el parametro de contraseña cifrada `?pw=...`) para descargar el contenido.
- **Estado**: Comprueba la disponibilidad del servidor en segundo plano realizando peticiones periodicas a `/api/health`.

### 3. Localizacion (i18n con Paraglide)
La internacionalizacion del proyecto esta gestionada a traves de Inlang Paraglide, facilitando el cambio dinamico de idioma entre ingles y español mediante el compilador de mensajes en tiempo de ejecucion. La preferencia se lee directamente del contexto del idioma cargado.

### 4. Estilos y Estetica de Alto Contraste
El diseño visual se ha optimizado para su uso en entornos de programacion profesional:
- **Ausencia de Animaciones**: Se eliminaron todas las transiciones complejas, calculos dinamicos de resortes (svelte/motion springs), pings y rebotes visuales para optimizar la velocidad y evitar distracciones.
- **Oscuro de Alto Contraste**: El fondo esta fijado en negro absoluto (#000000) con bordes delgados de alta definicion (#27272a) y textos en blanco de alta legibilidad (#ffffff), emulando una terminal.
- **Scrollbar Personalizado**: Reducido a su minima expresion con colores planos sin efectos luminosos.

---

## Tecnologias Principales

- **Svelte 5**: Utiliza Runes (`$state`, `$derived`, `$effect`) para una gestion del estado reactivo mas predecible y rapida.
- **SvelteKit 2**: Enrutador de paginas y estructura del framework.
- **Tailwind CSS v4**: Procesamiento de clases de utilidad optimizadas y compiladas.
- **Inlang Paraglide-JS**: Framework de internacionalizacion ultraligero y seguro a nivel de tipos.

---

## Scripts Disponibles

- `bun run dev`: Inicia el servidor de desarrollo local con recarga rapida.
- `bun run build`: Compila la aplicacion para produccion generando los bundles estaticos y SSR.
- `bun run check`: Ejecuta el analizador estatico de TypeScript y Svelte para detectar errores de tipos en tiempo de compilacion.
