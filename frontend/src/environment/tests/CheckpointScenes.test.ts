import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FreeCamera, NullEngine, Scene, Vector3, DirectionalLight, MeshBuilder } from '@babylonjs/core';
import { ClassroomScene } from '../../scenes/ClassroomScene';
import { SpaceStationScene } from '../../scenes/SpaceStationScene';
import { VisualDiscriminationScene } from '../../scenes/VisualDiscriminationScene';
import { CHECKPOINT_POSITIONS } from '../ActivityCheckpoint';

const state = vi.hoisted(() => ({ starts: [] as string[], checkpoints: [] as any[], listeners: new Map<string,Set<any>>() }));
vi.mock('../ActivityCheckpoint', async importOriginal => {
  const original = await importOriginal<typeof import('../ActivityCheckpoint')>();
  return {...original,ActivityCheckpoint:class {
    active=true;exitRequired=false;disposed=false;enter:any;enabled:any;
    constructor(_scene:any,_position:any,enabled:any,enter:any){this.enabled=enabled;this.enter=enter;state.checkpoints.push(this);}
    setActive(value:boolean){this.active=value;}requireExit(){this.exitRequired=true;}dispose(){this.disposed=true;}
  }};
});
vi.mock('../../ui/ExplorationHud',()=>({ExplorationHud:class {
  setPointerLocked(){}setSoundEnabled(){}setBusy(){}dispose(){}showLookUnavailable(){}
}}));
vi.mock('../../ui/ExplorationPreferences',()=>({getExplorationSoundEnabled:()=>false,saveExplorationSoundEnabled(){}}));
vi.mock('../../ui/ExplorationQuality',()=>({getExplorationQuality:()=> 'balanced',saveExplorationQuality(){}}));
vi.mock('../ExplorationAccents',()=>({createExplorationAccents:()=>[]}));
vi.mock('../ExplorationVisuals',()=>({ExplorationVisuals:class {dispose(){}}}));
vi.mock('../../guides/VirtualGuideManager',()=>({VirtualGuideManager:class {isOpen=false;
  readonly options:any;
  constructor(_scene:any,options:any){this.options=options;}
  dispose(){}
  open(){if(this.isOpen)return;this.isOpen=true;this.options.beforeOpen();state.checkpoints[0].completeGuide=this.options.onComplete;}
  setQuality(){}}}));
vi.mock('../../scenes/SceneVisuals',()=>({configureSceneAntialiasing(){}}));
vi.mock('../../audio/AudioManager',()=>({AudioManager:class {initialize(){return Promise.resolve();}setEnabled(){}dispose(){}stopAmbientAudio(){}startAmbientAudio(){}setAmbientVolume(){}setActivityAmbience(){}}}));
vi.mock('../../characters/CharacterManager',()=>({CharacterManager:class {initialize(){return Promise.resolve();}setMode(){}dispose(){}}}));
vi.mock('../../characters/SpaceCharacterManager',()=>({SpaceCharacterManager:class {initialize(){return Promise.resolve();}lookAtActivityParticipant(){}dispose(){}}}));
vi.mock('../../characters/MuseumCharacterManager',()=>({MuseumCharacterManager:class {initialize(){return Promise.resolve();}setMode(){}dispose(){}}}));
vi.mock('../../ambient/AmbientBehaviorManager',()=>({AmbientBehaviorManager:class {start(){}stop(){}dispose(){}}}));
vi.mock('../../ambient/SpaceAmbientManager',()=>({SpaceAmbientManager:class {start(){}setMode(){}setCondition(){}dispose(){}}}));
vi.mock('../../distractors/DistractorManager',()=>({DistractorManager:class {dispose(){}}}));
vi.mock('../../distractors/CPTDistractorManager',()=>({CPTDistractorManager:class {dispose(){}}}));
vi.mock('../../activities/visual-discrimination/VisualDiscriminationDistractorManager',()=>({VisualDiscriminationDistractorManager:class {dispose(){}}}));
vi.mock('../../activities/GoNoGoActivity',()=>({GoNoGoActivity:class {showInstructions(){state.starts.push('classroom');}dispose(){}}}));
vi.mock('../../activities/CPTActivity',()=>({CPTActivity:class {showInstructions(){state.starts.push('space');}dispose(){}}}));
vi.mock('../../activities/visual-discrimination/VisualDiscriminationController',()=>({VisualDiscriminationController:class {showInstructions(){state.starts.push('museum');}dispose(){}}}));
vi.mock('../../camera/CameraManager',()=>({CameraManager:class {
  scene:any;constructor(options:any){this.scene=options.scene;new FreeCamera('exploration',options.explorationPosition,this.scene);}
  enterExplorationMode(){this.scene.activeCamera=this.scene.cameras[0];}
  async enterEvaluationMode(){}disablePointerLock(){}isPointerLocked(){return false;}onPointerLockChange(){return ()=>{};}dispose(){}
}}));
function layout(scene:Scene){const panel=MeshBuilder.CreatePlane('panel',{},scene);return{
  explorationEyePosition:new Vector3(0,1.52,-2),explorationLookAt:new Vector3(0,2,5),studentEyePosition:new Vector3(0,1.3,-7),studentLookAt:new Vector3(0,2,5),
  stimulusAnchorPosition:new Vector3(0,2,5),evaluationEyePosition:new Vector3(0,1.5,-3),evaluationLookAt:new Vector3(0,2,5),
  cameraBounds:{minX:-7,maxX:7,minZ:-7,maxZ:5},collisionMeshes:[],evaluationHiddenMeshes:[],shadowCasters:[],shadowReceivers:[],
  shadowLight:new DirectionalLight('sun',new Vector3(0,-1,1),scene),ambientElements:{},distractorAnchors:{},cptScreenMesh:panel,activityPanelMesh:panel};}
vi.mock('../ClassroomBuilder',()=>({ClassroomBuilder:class {scene:Scene;constructor(scene:Scene){this.scene=scene;}build(){return layout(this.scene);}}}));
vi.mock('../SpaceStationBuilder',()=>({SpaceStationBuilder:class {scene:Scene;constructor(scene:Scene){this.scene=scene;}build(){return layout(this.scene);}}}));
vi.mock('../MuseumBuilder',()=>({MuseumBuilder:class {scene:Scene;constructor(scene:Scene){this.scene=scene;}build(){return layout(this.scene);}}}));

let engine:NullEngine;
const controllers:Array<{dispose():void}>=[];
beforeEach(()=>{
 state.starts=[];state.checkpoints=[];state.listeners.clear();engine=new NullEngine();
 vi.stubGlobal('document',{addEventListener:(name:string,fn:any)=>{const list=state.listeners.get(name)??new Set();list.add(fn);state.listeners.set(name,list);},removeEventListener:(name:string,fn:any)=>state.listeners.get(name)?.delete(fn)});
});
afterEach(()=>{controllers.splice(0).forEach(c=>c.dispose());engine.dispose();vi.unstubAllGlobals();});
const configs=[['classroom',ClassroomScene],['space',SpaceStationScene],['museum',VisualDiscriminationScene]] as const;
describe('three scene checkpoint integrations (isolated renderer and browser services)',()=>{
 it.each(configs)('%s opens one task, Escape returns with position, and reentry is gated',async(theme,Controller)=>{
   const onExploreAgain=vi.fn(),onResult=vi.fn();const canvas={addEventListener(){},removeEventListener(){},focus(){}} as unknown as HTMLCanvasElement;
   const telemetry={onExploreAgain,onStateChange:vi.fn(),onBlockStart:vi.fn(),onTrialStart:vi.fn(),onTrialEnd:vi.fn(),onDistractor:vi.fn(),onActivityResult:onResult};
   const controller=new Controller(engine,canvas,vi.fn(),telemetry);controllers.push(controller);
   const scene=controller.create();expect(state.starts).toEqual([]);
   const p=CHECKPOINT_POSITIONS[theme];scene.activeCamera!.position.set(p[0],1.52,p[2]);
   const checkpoint=state.checkpoints[0];expect(checkpoint.enabled()).toBe(true);
   checkpoint.enter();checkpoint.enter();
   expect(state.starts).toEqual([]);
   expect(checkpoint.enabled()).toBe(false);
   checkpoint.completeGuide();
   await vi.waitFor(()=>expect(state.starts).toEqual([theme]));
   expect(checkpoint.active).toBe(false);
   const event={code:'Escape',repeat:false,preventDefault:vi.fn(),stopImmediatePropagation:vi.fn()};
   for(const fn of [...state.listeners.get('keydown')!])fn(event);
   expect(onExploreAgain).toHaveBeenCalledWith([p[0],1.52,p[2]]);expect(onResult).not.toHaveBeenCalled();
   controller.dispose();expect(checkpoint.disposed).toBe(true);
   const restarted=new Controller(engine,canvas,vi.fn(),telemetry);controllers.push(restarted);const resumed=restarted.create();
   restarted.restoreExplorationPosition([p[0],1.52,p[2]]);expect(state.checkpoints.at(-1).exitRequired).toBe(true);
   expect(resumed.activeCamera!.position.z).toBe(p[2]);
 });
});
