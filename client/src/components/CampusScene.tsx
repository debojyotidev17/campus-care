import { Canvas, useFrame } from '@react-three/fiber';
import { Suspense, useMemo, useRef } from 'react';
import { Group, Vector3 } from 'three';

function PathSegment({from,to}:{from:[number,number];to:[number,number]}){
 const geometry=useMemo(()=>{const a=new Vector3(from[0],0,from[1]),b=new Vector3(to[0],0,to[1]),delta=b.clone().sub(a);return {midpoint:a.add(b).multiplyScalar(.5),length:delta.length(),rotation:Math.atan2(delta.x,delta.z)};},[from,to]);
 return <mesh position={[geometry.midpoint.x,.012,geometry.midpoint.z]} rotation={[0,geometry.rotation,0]}><boxGeometry args={[.12,.018,geometry.length]}/><meshStandardMaterial color="#c6d4a6" roughness={.9}/></mesh>;
}
function Building({position,size,color,roof}:{position:[number,number,number];size:[number,number,number];color:string;roof:string}){
 const [width,height,depth]=size;
 const windows=useMemo(()=>Array.from({length:3},(_,i)=>-.22+i*.22),[]);
 return <group position={position}>
  <mesh position={[0,height/2,0]} castShadow receiveShadow><boxGeometry args={[width,height,depth]}/><meshStandardMaterial color={color} roughness={.82}/></mesh>
  <mesh position={[0,height+.035,0]} castShadow><boxGeometry args={[width+.055,.07,depth+.055]}/><meshStandardMaterial color={roof} roughness={.72}/></mesh>
  {windows.map((x,i)=><mesh key={i} position={[x*width,height*.62,depth/2+.006]}><boxGeometry args={[.095,.13,.015]}/><meshStandardMaterial color="#dce9d7" emissive="#b4c68a" emissiveIntensity={.12}/></mesh>)}
  <mesh position={[0,.08,depth/2+.012]}><boxGeometry args={[.17,.22,.025]}/><meshStandardMaterial color="#f5f3e9"/></mesh>
 </group>;
}
function Tree({position}:{position:[number,number,number]}){return <group position={position}>
 <mesh position={[0,.13,0]}><cylinderGeometry args={[.025,.035,.25,7]}/><meshStandardMaterial color="#927d5c"/></mesh>
 <mesh position={[0,.34,0]}><icosahedronGeometry args={[.2,1]}/><meshStandardMaterial color="#7b9a70" roughness={1}/></mesh>
 <mesh position={[.06,.48,.015]}><icosahedronGeometry args={[.14,1]}/><meshStandardMaterial color="#97ad7b" roughness={1}/></mesh>
 </group>}
function CampusDiorama(){
 const map=useRef<Group>(null);
 useFrame(({clock})=>{if(map.current){map.current.rotation.y=.17+Math.sin(clock.elapsedTime*.22)*.035;map.current.position.y=Math.sin(clock.elapsedTime*.55)*.018;}});
 const trees:[[number,number,number],[number,number,number],[number,number,number],[number,number,number]]=[[-1.35,.04,.55],[-.5,.04,.86],[.5,.04,.85],[1.32,.04,.48]];
 const path:[[number,number],[number,number]][]=[[[-1.15,.55],[-.55,.55]],[[-.55,.55],[-.18,.26]],[[-.18,.26],[.48,.26]],[[.48,.26],[1.05,.26]]];
 return <group ref={map} rotation={[-.12,0,0]}>
  <mesh position={[0,-.12,0]} receiveShadow><boxGeometry args={[3.55,.2,2.35]}/><meshStandardMaterial color="#e6e8dc" roughness={.94}/></mesh>
  <mesh position={[0,-.012,0]}><boxGeometry args={[3.42,.025,2.22]}/><meshStandardMaterial color="#f2f1e8" roughness={1}/></mesh>
  <Building position={[-.94,0,-.35]} size={[.78,.66,.6]} color="#d5dfc9" roof="#7c9274"/>
  <Building position={[.02,0,-.48]} size={[.74,.89,.64]} color="#d8dfd2" roof="#607a68"/>
  <Building position={[1.02,0,-.3]} size={[.82,.62,.68]} color="#d1dfc5" roof="#50735e"/>
  {path.map(([from,to],i)=><PathSegment key={i} from={from} to={to}/>)}
  {trees.map((position,i)=><Tree key={i} position={position}/>)}
  <mesh position={[1.02,.84,-.3]}><cylinderGeometry args={[.025,.045,.15,10]}/><meshStandardMaterial color="#bdcb78"/></mesh>
  <mesh position={[1.02,.96,-.3]}><sphereGeometry args={[.105,24,24]}/><meshStandardMaterial color="#dce989" emissive="#a6b85a" emissiveIntensity={.4}/></mesh>
  <mesh position={[1.02,.96,-.3]}><sphereGeometry args={[.17,24,24]}/><meshBasicMaterial color="#dce989" transparent opacity={.12}/></mesh>
  <mesh position={[-1.2,.12,.9]}><cylinderGeometry args={[.07,.07,.025,24]}/><meshStandardMaterial color="#879984"/></mesh>
  <mesh position={[-1.2,.27,.9]}><sphereGeometry args={[.075,20,20]}/><meshStandardMaterial color="#244941"/></mesh>
 </group>;
}
export default function CampusScene(){return <div className="campus-scene" aria-label="A miniature campus map showing a path to student support" role="img"><Canvas shadows camera={{position:[0,2.4,4.8],fov:34}} dpr={[1,1.5]}><ambientLight intensity={1.35}/><directionalLight castShadow position={[2.5,4,3]} intensity={1.25} shadow-mapSize-width={512} shadow-mapSize-height={512}/><Suspense fallback={null}><CampusDiorama/></Suspense></Canvas></div>}
