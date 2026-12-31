import { expect, test } from "@playwright/test";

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
            choices[1]!.click();
            if (!document.querySelector('[data-choice="retry"]')) throw Error("Falta ayuda");
            choices[theme === "museum" ? 2 : 0]!.click();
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
