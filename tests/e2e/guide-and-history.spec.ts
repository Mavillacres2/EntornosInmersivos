import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function phaseOneReport(page:Page,omitCpt=false) {
  await page.goto("/e2e/harness.html");
  await page.evaluate(async omitCpt=>{
    const styles="/src/style.css";
    await import(styles);
    const path="/src/specialist/SpecialistResultsView.ts";
    const {SpecialistResultsView}=await import(path);
    const go=[{globalTrialNumber:1,blockNumber:2,condition:"visual",stimulusType:"go",correct:true,reactionTimeMs:400,omission:false,commissionError:false},
      {globalTrialNumber:2,blockNumber:2,condition:"visual",stimulusType:"go",correct:false,reactionTimeMs:null,omission:true,commissionError:false},
      {globalTrialNumber:3,blockNumber:2,condition:"visual",stimulusType:"no-go",correct:false,reactionTimeMs:300,omission:false,commissionError:true}];
    const cpt=[400,500,600,null].map((reactionTimeMs,i)=>({globalTrialNumber:i+1,blockNumber:2,condition:"visual",isTarget:true,hit:reactionTimeMs!==null,correctRejection:false,reactionTimeMs,omission:reactionTimeMs===null,commissionError:false}));
    const museum=[{trialId:1,blockIndex:0,blockType:"none",difficulty:"medium",isCorrect:true,isOmission:false,rtMs:800},
      {trialId:2,blockIndex:0,blockType:"none",difficulty:"hard",isCorrect:false,isOmission:false,rtMs:900}];
    const activities=[{scenarioId:"classroom",activityId:"go-no-go",attemptId:"go",result:{trials:go,totalTrials:3,totalCorrectResponses:1,totalGoTrials:2,totalNoGoTrials:1,correctGoResponses:1,correctNoGoInhibitions:0,omissions:1,commissionErrors:1}},
      {scenarioId:"space-station",activityId:"cpt",attemptId:"cpt",result:{trials:cpt,totalTrials:4,hits:3,correctRejections:0,targets:4,nonTargets:0,omissions:1,commissionErrors:0}},
      {scenarioId:"interactive-museum",activityId:"visual-discrimination",attemptId:"museum",result:{trials:museum,global:{totalTrials:2,hits:1,errors:1,omissions:0,netScore:0}}}].filter(a=>!omitCpt||a.activityId!=="cpt");
    const samples=[1,0,null].map((value,i)=>({elapsedMs:(i+1)*1000,scenarioId:"space-station",activityId:"cpt",condition:"visual",attemptId:"cpt",activityState:"running-block",blockNumber:2,
      upperCamera:{head:{movementMagnitude:value,orientationDeviation:value},trunk:{movementMagnitude:value===null?null:value/10}},fullBodyCamera:{globalMotorActivity:null}}));
    const events=[{elapsedMs:1500,scenarioId:"space-station",activityId:"cpt",condition:"visual",attemptId:"cpt",activityState:"running-block",blockNumber:2,type:"DISTRACTOR_STARTED"}];
    const summary={sampleCount:10,measurementVersions:["camera-quality-v3"],upperBodyQuality:{headMotion:8,headDeviated:0,trunkAvailable:8,lowTrunk:8,trunkLean:0},
      dataQuality:{headMeasuredSamples:8,trunkMeasuredSamples:7,bodyMeasuredSamples:0},posture:{source:"CAM2",shoulders:{count:8,mean:0},trunk:{count:0,mean:null}},
      byBlock:[{scenarioId:"space-station",blockNumber:2,condition:"visual",sampleCount:10}]};
    const session={sessionId:"synthetic-phase-one",participantCode:"SYNTHETIC",startedAt:new Date().toISOString(),status:"finished",activityResults:activities,summary:{evaluationOnly:summary}};
    const view=new SpecialistResultsView({});
    const detail=view.renderDetail(session,{samples,events,originalCount:10},document.body);
    const componentPath="/src/specialist/SpecialistComponents.ts";
    const {createSpecialistLayout}=await import(componentPath);
    const content=document.createElement("section");content.className="specialistContent";content.append(detail);
    const host=createSpecialistLayout({activeSection:"results",title:"Resultados de prueba",subtitle:"Sesión sintética para verificar la interfaz",actions:[]},content);
    document.body.replaceChildren(host);
  },omitCpt);
}

test("Primera fase: una biblioteca visible desde las seis secciones y foco recuperado",async({page})=>{
  await phaseOneReport(page);
  for(const [i,name] of ["Resumen general","Desempeño cognitivo","Distractores","Actividad corporal","Eventos relacionados","Datos técnicos"].entries()){
    await page.getByRole("button",{name,exact:true}).click();
    const trigger=page.getByRole("button",{name:"Biblioteca de indicadores",exact:true});
    await trigger.click();
    await expect(page.locator("dialog.resultsLibrary")).toHaveCount(1);
    await expect(page.getByRole("dialog",{name:"Biblioteca de indicadores"})).toBeVisible();
    expect(await page.locator("dialog.resultsLibrary").evaluate(d=>d.closest("[hidden]")===null)).toBe(true);
    if(i%2)await page.keyboard.press("Escape");else await page.getByRole("button",{name:"Cerrar biblioteca"}).click();
    await expect(trigger).toBeFocused();
  }
  await page.getByRole("button",{name:"Desempeño cognitivo",exact:true}).click();
  await page.getByRole("button",{name:"Ayuda de Rendimiento"}).click();
  await expect(page.locator("dialog.resultsLibrary")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Ayuda de Rendimiento"})).toBeFocused();
});

test("Primera fase: cada detalle elige su dimensión y permite cambiar actividad",async({page})=>{
  await phaseOneReport(page);
  await page.locator(".nxDimension").nth(0).getByRole("button").click();
  await expect(page.getByRole("combobox",{name:"Actividad evaluada",exact:true})).toHaveValue("1");
  await expect(page.locator("#nxPage1")).toHaveAttribute("data-dimension","attention");
  await expect(page.locator(".activityResultCard:visible [data-indicator=Omisiones]")).toBeVisible();
  await expect(page.locator(".activityResultCard:visible .statSupport")).toContainText("3 respuestas correctas cronometradas de 4 objetivos");
  await page.getByRole("combobox",{name:"Actividad evaluada",exact:true}).selectOption("2");
  await expect(page.getByText("Dificultad · Intermedio",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Resumen general",exact:true}).click();
  await page.locator(".nxDimension").nth(1).getByRole("button").click();
  await expect(page.getByRole("combobox",{name:"Actividad evaluada",exact:true})).toHaveValue("0");
  await expect(page.locator("#nxPage1")).toHaveAttribute("data-dimension","inhibition");
  await expect(page.locator('.activityResultCard:visible [data-indicator="Inhibiciones correctas No-Go"]')).toBeVisible();
  for(const [index,target] of [[2,"#nxPage3"],[3,"#nxPage2"]] as const){
    await page.getByRole("button",{name:"Resumen general",exact:true}).click();
    await page.locator(".nxDimension").nth(index).getByRole("button").click();await expect(page.locator(target)).toBeVisible();
  }
  await page.getByRole("combobox",{name:"Actividad",exact:true}).selectOption("1");
  await page.getByRole("combobox",{name:"Indicador",exact:true}).selectOption("3");
  await expect(page.locator("#nxPage2")).toContainText("3 respuestas correctas cronometradas de 4 objetivos");
  await expect(page.locator("#nxPage2")).toContainText("Pocas observaciones");
  await phaseOneReport(page,true);
  await page.locator(".nxDimension").nth(0).getByRole("button").click();
  await expect(page.getByRole("combobox",{name:"Actividad evaluada",exact:true})).toHaveValue("0");
  await expect(page.locator(".nxFocus")).toContainText("no está disponible");
});

test("Primera fase: errores históricos conservados y filtros temporales honestos",async({page})=>{
  await phaseOneReport(page);
  await page.getByRole("button",{name:"Eventos relacionados",exact:true}).click();
  await page.getByRole("combobox",{name:"Pista",exact:true}).selectOption({label:"Omisión"});
  await expect(page.locator(".nxAvailability")).toContainText("2 omisiones");
  await expect(page.locator(".nxAvailability")).toContainText("no dispone de información temporal");
  await page.getByRole("combobox",{name:"Actividad",exact:true}).selectOption({label:"Estación espacial"});
  await page.getByRole("combobox",{name:"Bloque",exact:true}).selectOption({label:"2"});
  await page.getByRole("combobox",{name:"Condición",exact:true}).selectOption({label:"Visual"});
  await expect(page.locator(".nxAvailability")).toContainText("1 omisi");
  await page.getByLabel("Desde (s)").fill("200");
  await expect(page.locator(".nxAvailability")).toContainText("no es posible determinar");
  await expect(page.locator(".nxLane")).toHaveCount(0);
});

test("Primera fase: paneles con unidades separadas comparten tiempo y cursor",async({page},testInfo)=>{
  await phaseOneReport(page);
  await page.getByRole("button",{name:"Eventos relacionados",exact:true}).click();
  await expect(page.locator(".tracePanel")).toHaveCount(4);
  await expect(page.locator(".tracePanel").nth(0)).toContainText("° entre detecciones");
  await expect(page.locator(".tracePanel").nth(1)).toContainText("anchos de hombros");
  await expect(page.locator(".tracePanel").nth(2)).toContainText("Señal no disponible");
  await expect(page.locator(".tracePanel").nth(2).locator("path")).toHaveCount(0);
  const layout=await page.locator("svg[data-time-plot]").evaluateAll(nodes=>nodes.map(n=>({left:n.getBoundingClientRect().left,width:n.getBoundingClientRect().width})));
  expect(layout.every(p=>p.width>0&&Math.abs(p.left-layout[0].left)<1&&Math.abs(p.width-layout[0].width)<1)).toBe(true);
  await page.locator(".traceSeek").press("Home");await page.locator(".traceSeek").press("ArrowRight");
  await expect(page.locator(".traceReading")).toContainText("Cabeza 0 °");
  await page.locator(".traceSeek").press("End");
  await expect(page.locator(".traceReading")).toContainText("Cabeza —");
  const cursors=await page.locator(".traceCursor").evaluateAll(lines=>lines.map(l=>[l.getAttribute("x1"),l.getAttribute("data-time-ms")]));
  expect(cursors).toHaveLength(4);expect(new Set(cursors.map(c=>JSON.stringify(c))).size).toBe(1);expect(cursors[0][1]).toBe("3000");
  await page.getByRole("combobox",{name:"Actividad de la serie",exact:true}).selectOption("cpt");
  await page.getByRole("combobox",{name:"Condición de la serie",exact:true}).selectOption("visual");
  await page.getByRole("combobox",{name:"Fase",exact:true}).selectOption("valid");
  await expect(page.locator(".traceSummary")).toContainText("3 muestras");
  const domains=await page.locator("svg[data-time-plot]").evaluateAll(nodes=>nodes.map(n=>[n.getAttribute("data-time-start"),n.getAttribute("data-time-end")]));
  expect(new Set(domains.map(d=>JSON.stringify(d))).size).toBe(1);
  await page.getByLabel("Distractores",{exact:true}).uncheck();await expect(page.locator(".eventMarker")).toHaveCount(0);
  await page.getByRole("button",{name:"Restablecer",exact:true}).click();await expect(page.locator(".eventMarker")).toHaveCount(1);
  await page.screenshot({path:testInfo.outputPath("synchronized-tracks.png"),fullPage:true});
});

test("Primera fase: denominadores por cámara y exportaciones describen su alcance",async({page})=>{
  await phaseOneReport(page);
  await page.getByRole("button",{name:"Datos técnicos",exact:true}).click();
  await expect(page.locator(".qualityCaution")).toContainText("8 de 8 detecciones de tronco superior de CAM1");
  await page.getByRole("button",{name:"Prioridades de revisión"}).click();
  await expect(page.locator(".reviewChecklist")).toContainText("10 de 10");
  await expect(page.locator(".reviewChecklist")).toContainText("CAM2 · Muestras sin medición sobre el total");
  await expect(page.locator(".exportScope")).toContainText("3 muestras seleccionadas de 10 originales");
  const jsonPromise=page.waitForEvent("download");await page.locator('[data-export="json"]').click();
  const json=await jsonPromise;const data=JSON.parse(await readFile((await json.path())!,"utf8"));
  expect(data.exportInfo).toMatchObject({samplesIncluded:3,originalSamples:10,eventsIncluded:1,screenFiltersApplied:false});
  expect(data.session.activityResults[1].result).toMatchObject({hits:3,targets:4,totalTrials:4});
  expect(data.exportInfo.activities[1].observations).toMatchObject({timed:3,opportunities:4});
  const csvPromise=page.waitForEvent("download");await page.locator('[data-export="csv"]').click();
  const csv=await csvPromise;const text=await readFile((await csv.path())!,"utf8");
  expect(text.split("\n")).toHaveLength(4);expect(text).not.toMatch(/NaN|Infinity/);
  await page.emulateMedia({media:"print"});await expect(page.locator(".nxReport")).toContainText("3 aciertos cronometrados de 4 oportunidades");
  await expect(page.locator(".timelineChart")).toBeHidden();
});

for (const theme of ["classroom","space","museum"]) {
  test("Guía de " + theme + " se desplaza y sale antes de la práctica", async ({page}) => {
    await page.goto("/e2e/harness.html");
    await page.locator("body").click();
    const result = await page.evaluate(async theme => {
      const path = "/src/guides/VirtualGuideManager.ts";
      const {VirtualGuideManager} = await import(path);
      const babylon = "/e2e/guideEngine.ts";
      const {NullEngine, Scene, FreeCamera, Vector3} = await import(babylon);
      const engine = new NullEngine();
      const scene = new Scene(engine);
      new FreeCamera("tutorial", Vector3.Zero(), scene);
      const frame = () => scene.onBeforeRenderObservable.notifyObservers(scene);
      const wait = (ms:number) => new Promise(resolve=>setTimeout(resolve,ms));
      let closed = false;
      const guide = new VirtualGuideManager(scene, {theme, beforeOpen(){},onClose(){},onMenu(){},onComplete(){
        closed = !document.querySelector(".guideOverlay") && !scene.getTransformNodeByName("virtualGuide-root");
      }});
      try {
        guide.open();
        for (let n=0;n<200 && !guide.modelReady;n++) await wait(40);
        if(!guide.modelReady) throw new Error("Modelo sin cargar");
        engine.getDeltaTime=()=>16;
        frame();
        const node=scene.getTransformNodeByName("virtualGuide-root");
        const initial=node.position.x;
        for(let i=0;i<70;i++) frame();
        const moved=Math.abs(node.position.x-initial)>0.01;
        for(let i=0;i<2;i++){
          document.querySelector<HTMLButtonElement>('[data-action="written"]')!.click();
          if (i === 1) {
            const choices = document.querySelectorAll<HTMLButtonElement>(".guideTry");
            choices[theme === "museum" ? 0 : 1]!.click();
            if (!document.querySelector('[data-choice="retry"]')) throw Error("Falta ayuda");
            choices[theme === "museum" ? 1 : 0]!.click();
            if (!document.querySelector('[data-choice="correct"]')) throw Error("Falta confirmación");
          }
          document.querySelector<HTMLButtonElement>('[data-action="next"]')!.click();
          if(i<1) frame();
        }
        return {closed,moved,voice:guide.speech.snapshot().state};
      } finally {guide.dispose();engine.dispose();}
    },theme);
    expect(result).toEqual({closed:true,moved:true,voice:"idle"});
  });
}

test("Historial agrupado distingue fases y conserva más de cien eventos", async ({page}) => {
  await page.goto("/e2e/harness.html");
  await page.evaluate(async () => {
    const path = "/src/specialist/EventHistory.ts";
    const {eventHistory} = await import(path);
    const items = Array.from({length:104},(_,i)=>({scenarioId:i<102?null:"interactive-museum",
      activityState:i===102?"practice":"running-block",type:"POSTURE_CHANGE",elapsedMs:i*1000}));
    document.body.replaceChildren(eventHistory(items,[],()=>"Museo",String));
  });
  await expect(page.getByText("Entre actividades · 102")).toBeHidden();
  await page.getByText("Consultar historial", {exact:false}).click();
  await expect(page.getByText("Práctica · 1")).toBeVisible();
  await expect(page.getByText("Museo · 1")).toBeVisible();
  await page.getByText("Entre actividades · 102").click();
  await page.getByText("Cambio de postura · 102").click();
  await expect(page.locator("li")).toHaveCount(102);
});
test("Respaldo local si la IA no responde", async ({page})=>{
  await page.goto("/e2e/harness.html");
  await page.evaluate(async ()=>{
    const path="/src/specialist/ReadingGuide.ts";
    const {readingGuide}=await import(path);
    const guide=readingGuide({}, {review:async()=>{throw Error("offline")}});
    guide.activity("Museo",[["Distractores programados",10],["Programados sin inicio",7]]);
    guide.attach(document.body);
  });
  await page.getByText("Priorizar con IA local").click();
  await expect(page.locator(".aiReview p")).toContainText("Revisión por reglas");
  await expect(page.locator(".aiReview p")).toContainText("7 de 10");
});

test("Gráfica separa interrupciones de las rondas válidas", async ({page})=>{
  await page.goto("/e2e/harness.html");
  await page.evaluate(async ()=>{
    const path = "/src/specialist/SpecialistResultsView.ts";
    const {SpecialistResultsView} = await import(path);
    const view = new SpecialistResultsView({mode:"results"});
    const samples = ["a","b","b"].map((attemptId,i)=>({
      elapsedMs:i*1000,scenarioId:"classroom",activityState:"running-block",blockNumber:1,attemptId,
      upperCamera:{head:{movementMagnitude:i},trunk:{movementMagnitude:i+1}}
    }));
    const events = [{...samples[1],type:"DISTRACTOR_STARTED",details:{distractorType:"visual"}}];
    const detail = view.renderDetail({participantCode:"TEST",startedAt:new Date().toISOString(),activityResults:[],
      status:"active",summary:{interruptions:[samples[0]],evaluationOnly:{sampleCount:2}}},{samples,events},document.body);
    const host=document.createElement("div");host.id="specialistApp";host.append(detail);document.body.replaceChildren(host);
  });
  await expect(page.locator(".nxTabs button")).toHaveCount(6);
  await expect(page.locator("#nxPage0")).toBeVisible();
  await expect(page.locator(".nxDimension")).toHaveCount(4);
  await page.emulateMedia({media:"print"});
  await expect(page.locator(".nxReport")).toBeVisible();
  await expect(page.locator("#nxPage4")).toBeHidden();
  await page.emulateMedia({media:"screen"});
  await page.getByRole("button",{name:"Eventos relacionados",exact:true}).click();
  const phase = page.getByRole("combobox",{name:"Fase",exact:true});
  await phase.selectOption("excluded");
  await expect(page.locator(".traceReading")).toContainText("Intento interrumpido");
  await expect(page.locator(".eventMarker")).toHaveCount(0);
  await phase.selectOption("valid");
  await expect(page.locator(".eventMarker")).toHaveCount(1);
  await page.getByRole("checkbox",{name:"Distractores",exact:true}).uncheck();
  await expect(page.locator(".eventMarker")).toHaveCount(0);
  await page.locator(".traceSeek").press("End");
  await expect(page.locator(".traceReading")).toContainText("Tronco 3");
  await page.getByRole("button",{name:"Restablecer"}).click();
  await expect(page.locator(".traceSummary")).toContainText("3 muestras");
});

test("Prioridades de lectura usan las oportunidades de respuesta y de espera", async ({page})=>{
  await page.goto("/e2e/harness.html");
  await page.evaluate(async ()=>{
    const module="/src/specialist/ReadingGuide.ts";
    const {readingGuide}=await import(module);
    const guide=readingGuide({}, {review:async (items:any[])=>{
      if(items.length!==2 || items[0].total!==34 || items[1].total!==107) throw Error("Totales incorrectos");
      return "omisiones";
    }});
    guide.activity("CPT",[["Ensayos",141],["Omisiones",6],["Errores de comisión",2],["Ensayos de respuesta",34],["Ensayos de espera",107]]);
    guide.attach(document.body);
  });
  await page.getByText("Cómo interpretar estos resultados").click();
  await expect(page.locator(".indicatorHelp dd").nth(2)).toContainText("Una omisión");
  await expect(page.locator(".sessionReading")).toContainText("6 de 34");
  await expect(page.locator(".reviewChecklist")).toContainText("2 de 107");
  await page.getByText("Priorizar con IA local").click();
  await expect(page.locator(".aiReview p")).toContainText("Prioridad sugerida por IA local");
  await expect(page.locator(".aiReview p")).toContainText("6 de 34");
});

test("Salir por menú requiere confirmación antes de descartar el intento", async ({page})=>{
  await page.goto("/e2e/harness.html");
  await page.clock.install();
  await page.evaluate(async ()=>{
    const path = "/src/flow/EvaluationJourney.ts";
    const {EvaluationJourney} = await import(path);
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    document.body.append(canvas);
    const records:string[] = [];
    const journey = new EvaluationJourney({},canvas,{
      getSessionId:()=>"TEST",onResultSaved:()=>()=>{},setActiveScenario:()=>({onStateChange(){}}),
      interruptActivity:(reason:string)=>records.push(reason),flushPending:async()=>true
    },()=>({create:()=>({}),dispose:()=>records.push("disposed")}),()=>{},()=>{});
    journey.flow.menu();
    journey.startActivity("classroom");
    (window as any).records = records;
  });
  await expect(page.locator(".moveLesson")).toBeVisible();
  await page.getByRole("button",{name:"¡Vamos!",exact:true}).click();
  await expect(page.locator(".moveLesson")).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).records)).toEqual([]);
  const button=page.locator(".activityExit");
  await button.click();
  await expect(button).toHaveAttribute("data-warning","true");
  await page.clock.fastForward(4100);
  await expect(button).not.toHaveAttribute("data-warning","true");
  await button.click();
  expect(await page.evaluate(()=>(window as any).records)).toEqual([]);
  await button.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await page.evaluate(()=>(window as any).records)).toEqual(["exit-requested","disposed"]);
});

test("Prioridades de CAM1 conservan coberturas pequeñas y separan hombros de tronco",async ({page})=>{
  await page.goto("/e2e/harness.html");
  await page.evaluate(async ()=>{
    const module="/src/specialist/ReadingGuide.ts";
    const {readingGuide}=await import(module);
    const guide=readingGuide({measurementVersions:["camera-quality-v3"],sampleCount:2910,
      upperBodyQuality:{trunkAvailable:2910,headMotion:2910,headDeviated:0,trunkLean:1},
      dataQuality:{headMeasuredSamples:2910,trunkMeasuredSamples:2909},
      posture:{shoulders:{count:2910,mean:4},trunk:{count:1,mean:15}}},{review:async()=>"inclinacion"});
    guide.attach(guide.section);
    document.body.append(guide.section);
  });
  await expect(page.locator(".sessionReading")).toContainText(/0[.,]03 %/);
  await expect(page.locator(".qualityCaution")).toContainText("4°");
  await expect(page.locator(".qualityCaution")).not.toContainText("15°");
  await page.locator(".aiReview button").click();
  await expect(page.locator(".aiReview p")).toContainText(/99[.,]97 %/);
});

test("Biblioteca de resultados filtra por sección, busca sin tilde y devuelve el foco", async ({page}) => {
  await page.goto("/e2e/harness.html");
  await page.evaluate(async () => {
    const path = "/src/specialist/ResultsLibrary.ts";
    const {resultsLibrary} = await import(path);
    resultsLibrary(document.body)(document.body,"Movimiento");
  });
  const button = page.getByRole("button",{name:"Ayuda de Movimiento"});
  await button.click();
  await expect(page.getByRole("combobox")).toHaveValue("Movimiento");
  await expect(page.locator(".libraryEntries")).toContainText("Desvío de cabeza");
  await page.getByRole("searchbox").fill("omision");
  await expect(page.locator(".libraryEntries h3").first()).toHaveText("Omisiones");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(button).toBeFocused();
});

test("F9 informe compara bloques con oportunidades distintas",async({page})=>{
  await page.goto("/e2e/harness.html");
  await page.evaluate(async()=>{
    const path="/src/specialist/SpecialistResultsView.ts";
    const {SpecialistResultsView}=await import(path);
    const scenarioId="space-station";
    const trials=[true,false,true].map((hit,i)=>({hit,correctRejection:false,isTarget:true,omission:!hit,commissionError:false,
      condition:i?"visual":"baseline",blockNumber:i?2:1,reactionTimeMs:hit?400:null}));
    const activityResults=[{scenarioId,activityId:"cpt",result:{trials,totalTrials:3,targets:3,nonTargets:0,hits:2,correctRejections:0,omissions:1,commissionErrors:0}}];
    const view=new SpecialistResultsView({mode:"results"});
    const detail=view.renderDetail({participantCode:"TEST",startedAt:new Date().toISOString(),activityResults,status:"finished",summary:{evaluationOnly:{sampleCount:0}}},
      {samples:[],events:[{scenarioId,type:"DISTRACTOR_STARTED",blockNumber:2,elapsedMs:500,activityState:"running-block"}]},document.body);
    const host=document.createElement("div");host.id="specialistApp";host.append(detail);document.body.replaceChildren(host);
  });
  await expect(page.locator(".nxRound").last()).toContainText("50 pp menos");
  await expect(page.locator(".nxDimension").first()).toContainText("1 de 3");
  await expect(page.locator(".nxDimension").nth(1)).toContainText("Sin datos suficientes");
  await page.emulateMedia({media:"print"});
  await expect(page.locator(".nxRound").last()).toBeVisible();
  await expect(page.locator(".timelineChart")).toBeHidden();
});
