import "./resultsLibrary.css";

const topics = {
  Rendimiento: [
    ["Go / No-Go · Aula", "Responder a una señal y esperar ante otra. Para interpretar los errores, separe las ocasiones de responder de las de esperar."],
    ["CPT · Estación espacial", "Prueba de ejecución continua. Se responde a los objetivos y se espera ante los demás estímulos. Muchos aciertos de espera pueden ocultar omisiones de objetivos."],
    ["Discriminación visual · Museo", "Hay que elegir la cara diferente. Una elección equivocada es un error de selección. Si se agota el tiempo sin elegir, es una omisión. La puntuación neta resta los errores de selección a los aciertos."],
    ["Ensayos, aciertos y precisión", "Un ensayo es una oportunidad de actuar o esperar. La precisión divide los aciertos entre todos los ensayos y multiplica por 100. Por ejemplo, 36 de 48 equivalen al 75 %. Compare rondas de la misma actividad."],
    ["Omisiones", "Faltó una respuesta esperada. Divida por los ensayos que requerían respuesta. Por ejemplo, 2 omisiones entre 10 objetivos son el 20 %, aunque hubiera 40 ensayos en total."],
    ["Errores de comisión", "Se respondió cuando tocaba esperar. Use como denominador los ensayos de espera. Las inhibiciones y rechazos correctos son las veces que sí se esperó."],
    ["Tiempo de reacción · media y mediana", "Solo se cronometran respuestas correctas. Mil milisegundos (ms) son un segundo. La media es el promedio. La mediana es el centro de los tiempos ordenados y cambia menos ante respuestas muy lentas."],
    ["Coeficiente de variación (CV)", "Desviación estándar de los tiempos de acierto dividida por su media y multiplicada por 100. Por ejemplo, 100 ms de dispersión sobre 500 ms de media equivalen al 20 %. Se necesitan dos o más tiempos y una media positiva. Una cifra mayor indica más dispersión relativa, sin umbrales clínicos."],
    ["Desviación estándar y aciertos prolongados", "La desviación estándar describe la dispersión de los tiempos. Con al menos ocho aciertos cronometrados, se marcan tiempos superiores al tercer cuartil más 1,5 veces la distancia entre el primer y el tercer cuartil. Se conservan en la media. Es un criterio descriptivo."]
  ],
  Cobertura: [
    ["Cierres oculares y parpadeos", "Se cuentan eventos de evaluación con ronda identificada, excluyendo intentos interrumpidos. Un cierre bilateral cuenta una vez. La duración media usa eventos con duración válida. Una detección unilateral puede deberse a visibilidad parcial. No se infiere mirada ni atención."],
    ["Muestras y cobertura", "Una muestra es un registro en un instante. La cobertura expresa qué parte de los registros contiene ese dato. Una cobertura del 80 % significa que faltó el dato en 20 de cada 100 muestras. No mide exactitud."],
    ["Datos ausentes y calidad baja", "Un guion indica que falta información. Un cero es un valor medido. CAM1 puede detectar movimiento de hombros aun sin ver las caderas. Revise qué indicador conserva datos antes de comparar."],
    ["Inclinación de tronco y desnivel de hombros", "En las nuevas sesiones CAM2 mide el tronco y CAM1 mide los hombros. El eje hombros-caderas se compara con la vertical. Los hombros se comparan con la horizontal. Son ángulos absolutos proyectados en la imagen. Una cámara inclinada puede alterar ambos. Una muestra aislada no describe una tendencia."],
    ["Prioridad sugerida por IA", "El modelo local elige entre incidencias calculadas. Si hay limitaciones de cobertura o exposición, se le presentan primero. Los recuentos y recomendaciones proceden de reglas. La prioridad orienta la revisión, sin clasificar al participante."]
  ],
  Movimiento: [
    ["Desvío de cabeza", "Porcentaje de orientaciones medidas que se apartaron de la referencia calibrada. No representa el porcentaje de tiempo distraído ni la dirección exacta de la mirada."],
    ["Episodios, duración y retorno", "Un episodio agrupa un desvío con inicio y fin. Se muestran la suma de sus duraciones, su promedio y el máximo en segundos. El retorno resume la latencia registrada hasta recuperar la orientación de referencia."],
    ["Movimiento y variabilidad", "El movimiento mide el cambio de posición entre detecciones. La variabilidad resume cuánto fluctúa ese cambio. Son valores derivados, no centímetros ni grados. Compare mediciones con encuadres y cobertura semejantes."],
    ["Actividad motora global · CAM2", "Resume el movimiento corporal observado por la cámara de cuerpo completo. Si CAM2 no estuvo disponible, el guion no significa que el participante estuviera inmóvil."],
    ["Orientaciones tras distractores y latencia", "Cuenta las orientaciones asociadas temporalmente a un inicio registrado. El intervalo medio indica los milisegundos transcurridos hasta el desvío. La cercanía temporal por sí sola no explica el movimiento."]
  ],
  Cronología: [
    ["Línea temporal y filtros", "El eje horizontal muestra tiempo desde el inicio de la sesión. El vertical muestra magnitud de movimiento. Compare picos de una misma serie y filtre por actividad o ronda antes de sacar conclusiones."],
    ["Marcadores e historial de eventos", "Las líneas verticales señalan inicios registrados de distractores. El historial agrupa sucesos como giros, cambios de postura y parpadeos. Un evento puede abarcar varias muestras."],
    ["Integridad e interrupciones", "La gráfica y el CSV usan una selección que puede incluir práctica y pausas. El resumen utiliza la evaluación válida cuando hay marcas de fase. Se excluyen intentos interrumpidos identificables y episodios incompletos. Consulte el JSON para revisar el registro."]
  ],
  Distractores: [
    ["Condición prevista y ronda", "La ronda sin distractores sirve de referencia. Visual añade imagen, auditiva añade sonido y combinada reúne ambos. Compare dentro del mismo escenario y considere el orden, la práctica y el cansancio."],
    ["Programado e inicio registrado", "Programado significa previsto. Un inicio confirma la activación registrada por el sistema, sin garantizar que el participante la percibiera. Cero inicios en una ronda prevista con distractores exige revisar la exposición."],
    ["Con inicio y sin inicio · Museo", "Sin inicio reúne ensayos sin estímulo previsto y ensayos donde no llegó a activarse. Una respuesta rápida puede adelantarse al inicio. Compare también la condición asignada para evitar seleccionar solo respuestas lentas."],
    ["Combinado solo visual", "Se registró imagen en una ronda combinada sin confirmación de sonido. No lo cuente como exposición audiovisual completa."]
  ]
};

type Topic = keyof typeof topics;
const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function resultsLibrary(root: HTMLElement) {
  const dialog = document.createElement("dialog");
  dialog.className = "resultsLibrary";
  dialog.setAttribute("aria-label","Biblioteca de indicadores");
  dialog.innerHTML = `<header><h2>Biblioteca de indicadores</h2><button type="button" aria-label="Cerrar biblioteca">×</button></header>
    <input type="search" placeholder="Buscar en toda la biblioteca" aria-label="Buscar indicador">
    <select aria-label="Sección de ayuda"><option value="">Todas las secciones</option></select>
    <div class="libraryEntries" aria-live="polite"></div>`;
  const input = dialog.querySelector("input")!;
  const select = dialog.querySelector("select")!;
  const entries = dialog.querySelector<HTMLElement>(".libraryEntries")!;
  for (const key of Object.keys(topics)) select.add(new Option(key,key));
  function render() {
    entries.replaceChildren();
    const search = normalize(input.value.trim());
    for (const [group, definitions] of Object.entries(topics)) {
      if (!search && select.value && group !== select.value) continue;
      for (const [name, explanation] of definitions) {
        const matches = (text: string) => (" " + normalize(text).replace(/[^a-z0-9]+/g, " ")).includes(" " + search);
        if (search && !matches(group + " " + name + " " + explanation)) continue;
        const item = document.createElement("article");
        const title = document.createElement("h3");
        title.textContent = name;
        item.append(title,document.createTextNode(explanation));
        if (search && matches(name)) entries.prepend(item);
        else entries.append(item);
      }
    }
    if (!entries.childElementCount) entries.textContent = "Sin coincidencias. Pruebe con otro término.";
    entries.scrollTop = 0;
  }
  input.onkeydown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
  };
  input.oninput = () => { if (input.value.trim()) select.value = ""; render(); };
  select.onchange = () => { input.value = ""; render(); };
  dialog.querySelector("button")!.onclick = () => dialog.close();
  root.append(dialog);
  return (container: Element, group?: Topic, existing?: HTMLButtonElement) => {
    const button = existing ?? document.createElement("button");
    if (!existing) {
      button.type = "button";
      button.className = "libraryTrigger";
      button.textContent = group ? "¿Cómo leerlo?" : "Biblioteca de indicadores";
      button.setAttribute("aria-label", group ? "Ayuda de " + group : button.textContent);
    }
    button.setAttribute("aria-haspopup","dialog");
    button.onclick = () => {
      input.value = "";
      select.value = group ?? "";
      render();
      dialog.showModal();
      input.focus();
    };
    if (!existing) container.append(button);
  };
}