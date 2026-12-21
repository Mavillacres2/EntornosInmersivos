import { afterEach, describe, expect, it, vi } from 'vitest';
import { FreeCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { ActivityCheckpoint, CHECKPOINT_POSITIONS } from '../ActivityCheckpoint';

afterEach(()=>vi.unstubAllGlobals());
describe('checkpoint marker geometry and real entry observer',()=>{
 it.each(Object.entries(CHECKPOINT_POSITIONS))('%s marker is visible, noncolliding and hides for evaluation',async(_theme,position)=>{
   class Canvas {
     width:number;height:number;
     constructor(width:number,height:number){this.width=width;this.height=height;}
     getContext(){return {canvas:this,fillRect(){},fillText(){}};}
   }
   vi.stubGlobal('OffscreenCanvas',Canvas);
   const engine=new NullEngine(),scene=new Scene(engine);
   const camera=new FreeCamera('exploration',new Vector3(0,1.52,-2),scene);scene.activeCamera=camera;
   const enter=vi.fn();let enabled=true;
   const before=scene.onBeforeRenderObservable.observers.length;
   const checkpoint=new ActivityCheckpoint(scene,position,()=>enabled,enter);
   expect(scene.meshes.filter(mesh=>mesh.metadata?.role==='activity-checkpoint')).toHaveLength(6);
   expect(scene.meshes.every(mesh=>!mesh.isPickable&&!mesh.checkCollisions)).toBe(true);
   camera.position.set(position[0],1.52,position[2]);scene.onBeforeRenderObservable.notifyObservers(scene);
   scene.onBeforeRenderObservable.notifyObservers(scene);expect(enter).toHaveBeenCalledOnce();
   checkpoint.setActive(false);expect(scene.meshes.every(mesh=>!mesh.isEnabled())).toBe(true);
   checkpoint.setActive(true);checkpoint.requireExit();scene.onBeforeRenderObservable.notifyObservers(scene);expect(enter).toHaveBeenCalledOnce();
   camera.position.z+=2;scene.onBeforeRenderObservable.notifyObservers(scene);
   camera.position.z-=2;enabled=false;scene.onBeforeRenderObservable.notifyObservers(scene);expect(enter).toHaveBeenCalledOnce();
   enabled=true;scene.onBeforeRenderObservable.notifyObservers(scene);expect(enter).toHaveBeenCalledTimes(2);
   checkpoint.dispose();expect(scene.meshes).toHaveLength(0);
   // Babylon removes observers on the next task, while disabling them immediately.
   await new Promise(resolve=>setTimeout(resolve,0));
   expect(scene.onBeforeRenderObservable.observers.length).toBe(before);
   scene.dispose();engine.dispose();
 });
});
