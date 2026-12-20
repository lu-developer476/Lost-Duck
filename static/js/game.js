const $ = (q) => document.querySelector(q);
const homeView = $('#inicio');
const gameView = $('#game-view');
function setGameView(active, pushHistory = true){
  homeView.hidden = active;
  gameView.hidden = !active;
  document.body.classList.toggle('game-view-active', active);
  const target = active ? '#partida' : '#inicio';
  if(pushHistory && location.hash !== target) history.pushState({screen: active ? 'game' : 'home'}, '', target);
  if(active) window.scrollTo({top:0,behavior:'auto'});
}
function returnHomeView(){
  stopGame();
  document.querySelectorAll('.modal.show').forEach(closeModal);
  if(location.hash === '#partida' && history.state?.screen === 'game') history.back();
  else {
    setGameView(false, false);
    history.replaceState({screen:'home'}, '', `${location.pathname}${location.search}#inicio`);
  }
}
window.addEventListener('popstate', () => {
  const active = location.hash === '#partida';
  setGameView(active, false);
  if(!active){
    stopGame();
    document.querySelectorAll('.modal.show').forEach(closeModal);
  }
});
if(location.hash === '#partida') setGameView(true, false);
function closeModal(el){if(!el)return;el.classList.remove('show');el.setAttribute('aria-hidden','true');}
function closePageModal(el){
  if(!el)return;
  const cancelSetup = el.id === 'setup' && !running;
  closeModal(el);
  if(cancelSetup) returnHomeView();
}
const modal=(id)=>{
  closeModal($('.modal.show'));
  if(id === 'setup'){if(running)stopGame();setGameView(true);}
  const el=$('#'+id);
  el.classList.add('show');
  el.setAttribute('aria-hidden','false');
};
document.querySelectorAll('[data-modal]').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();modal(b.dataset.modal)}));
document.querySelectorAll('.modal .close').forEach(b=>b.addEventListener('click',()=>closePageModal(b.closest('.modal'))));
document.querySelectorAll('[data-home-view]').forEach(b=>b.addEventListener('click',e=>{if(gameView.hidden)return;e.preventDefault();returnHomeView()}));
document.querySelectorAll('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closePageModal(m)}));

const soundSettings=(()=>{try{return {...{music:true,effects:true,musicVolume:35,effectsVolume:60},...JSON.parse(localStorage.getItem('pato-rescate-sound')||'{}')}}catch{return {music:true,effects:true,musicVolume:35,effectsVolume:60}}})();
class RiverSounds{
  constructor(settings){this.settings=settings;this.context=null;this.musicTimer=null;this.note=0;}
  wake(){if(!this.context){const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;this.context=new AudioContext();}if(this.context.state==='suspended')this.context.resume();}
  tone(frequency,duration=.12,volume=.12,type='sine',when=0,group='effects'){if(!this.context||!this.settings[group])return;const now=this.context.currentTime+when,osc=this.context.createOscillator(),gain=this.context.createGain();osc.type=type;osc.frequency.setValueAtTime(frequency,now);gain.gain.setValueAtTime(0.0001,now);gain.gain.exponentialRampToValueAtTime(volume*(this.settings[`${group}Volume`]/100),now+.015);gain.gain.exponentialRampToValueAtTime(.0001,now+duration);osc.connect(gain).connect(this.context.destination);osc.start(now);osc.stop(now+duration+.02);}
  effect(name){this.wake();if(!this.settings.effects)return;const sounds={tap:[[620,.05,.07,'sine']],move:[[330,.07,.055,'sine']],rescue:[[660,.11,.12,'sine'],[880,.16,.1,'sine']],star:[[780,.08,.1,'triangle'],[1170,.18,.12,'triangle']],shield:[[430,.14,.11,'sine'],[640,.22,.09,'sine']],hit:[[170,.22,.15,'sawtooth'],[115,.28,.11,'sawtooth']],blocked:[[270,.12,.1,'triangle']],finish:[[523,.13,.12,'sine'],[659,.15,.12,'sine'],[784,.25,.13,'sine']],level:[[392,.12,.08,'triangle'],[523,.16,.09,'triangle']]};(sounds[name]||[]).forEach(([f,d,v,t],index)=>this.tone(f,d,v,t,index*.09));}
  startMusic(){this.wake();if(!this.context||!this.settings.music||this.musicTimer)return;const play=()=>{if(!running||paused||!this.settings.music)return;const melody=[262,330,392,330,294,349,440,392];this.tone(melody[this.note++%melody.length],.55,.045,'triangle',0,'music');};play();this.musicTimer=window.setInterval(play,750);}
  stopMusic(){if(this.musicTimer){clearInterval(this.musicTimer);this.musicTimer=null;}}
  sync(){if(running&&!paused&&this.settings.music)this.startMusic();else this.stopMusic();}
}
const sounds=new RiverSounds(soundSettings);
function saveSoundSettings(){localStorage.setItem('pato-rescate-sound',JSON.stringify(soundSettings));const muted=!soundSettings.music&&!soundSettings.effects;$('.sound-button').classList.toggle('is-muted',muted);$('.sound-button').setAttribute('aria-label',muted?'Activar o configurar sonido':'Configurar sonido');}
function syncSoundControls(){['music','effects'].forEach(name=>{const input=$(`#${name}-enabled`);input.checked=soundSettings[name];});['music','effects'].forEach(name=>{const input=$(`#${name}-volume`),output=$(`#${name}-output`);input.value=soundSettings[`${name}Volume`];output.value=`${input.value}%`;output.textContent=output.value;});saveSoundSettings();sounds.sync();}

const canvas=$('#river-game'),ctx=canvas.getContext('2d');
const GAME_WIDTH=1000,GAME_HEIGHT=560,HORIZON_Y=145,PLAYER_Y=492;
function perspectiveT(y){return Math.max(0,Math.min(1,(y-HORIZON_Y)/(GAME_HEIGHT-HORIZON_Y)));}
function laneX(index,y=PLAYER_Y){const t=perspectiveT(y),spacing=35+(164-35)*t;return GAME_WIDTH/2+(index-2)*spacing;}
function depthScale(y){return .34+.82*perspectiveT(y);}
let running=false,paused=false,finished=false,lane=2,score=0,rescued=0,lives=3,objects=[],speed=2,last=0,spawnTimer=0,elapsed=0,shield=0,combo=1,lastRescueAt=0,playerName='Pipa',difficultyConfig,gameMode='rescate',routeStart=0,nextDuckAt=0;
const difficulties={tranquila:{baseSpeed:1.2,step:.13,maxSpeed:2.5,spawnEvery:720},movida:{baseSpeed:1.55,step:.18,maxSpeed:3.2,spawnEvery:630},torbellino:{baseSpeed:1.9,step:.22,maxSpeed:4,spawnEvery:550},huracan:{baseSpeed:2.1,step:.23,maxSpeed:4.5,spawnEvery:500},mareabrava:{baseSpeed:2.3,step:.25,maxSpeed:5,spawnEvery:450}};
function modeDuration(){return gameMode==='contrarreloj'?60000:gameMode==='supervivencia'?120000:gameMode==='oleadas'?225000:0;}
const routes=[
 {id:'rio',name:'Río alegre',water:'#46bcd0',wave:'rgba(255,255,255,.2)',duck:'#fff1c8',enemy:['log','fish','boat','rock','bottle'],accent:'#70c487'},
 {id:'atardecer',name:'Cañón dorado',water:'#b76d65',wave:'rgba(255,221,157,.3)',duck:'#fff0c3',enemy:['log','crab','heron','rock','tire'],accent:'#e4a05c'},
 {id:'pantano',name:'Pantano de juncos',water:'#367c73',wave:'rgba(196,239,192,.18)',duck:'#fff5ca',enemy:['lily','otter','net','turtle','bottle'],accent:'#749954'},
 {id:'noche',name:'Laguna lunar',water:'#174f79',wave:'rgba(183,230,243,.22)',duck:'#fff9d8',enemy:['whirlpool','fish','heron','rock','turtle'],accent:'#595a96'},
 {id:'cascada',name:'Cascada cristalina',water:'#299eb2',wave:'rgba(220,255,255,.36)',duck:'#fffbe6',enemy:['fish','heron','otter','tire','bottle'],accent:'#9be8e5'}
];
function level(){return routes[(routeStart+Math.floor(elapsed/45000))%routes.length]}
function levelNumber(){return Math.floor(elapsed/45000)+1}
// ---------- Visual-only rendering helpers (shared look between Lost Duck and Baby Otter) ----------
function rgbOf(c){if(Array.isArray(c))return c;const n=parseInt(c.slice(1),16);return [n>>16&255,n>>8&255,n&255];}
function mixRgb(a,b,k){const A=rgbOf(a),B=rgbOf(b);return A.map((v,i)=>v+(B[i]-v)*k);}
function rgba(c,a=1){const [r,g,b]=rgbOf(c);return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;}
function blob(g,x,y,r){g.moveTo(x+r,y);g.arc(x,y,r,0,Math.PI*2);}
// The heron: the bird both games share. Drawn facing right, feet near y=33, beak tip near x=41.
function drawHeron(g,t){
  const bob=Math.sin(t*.003)*1.1,sway=Math.sin(t*.0042)*1.4;
  g.save();g.translate(0,bob);g.lineCap='round';g.lineJoin='round';
  g.fillStyle='rgba(18,71,85,.16)';g.beginPath();g.ellipse(-11,34,25,4.5,0,0,Math.PI*2);g.fill();
  g.strokeStyle='rgba(232,255,250,.58)';g.lineWidth=1.6;g.beginPath();g.ellipse(-19,33,9+Math.sin(t*.004)*1.5,2.4,0,0,Math.PI*2);g.ellipse(-3,32,8+Math.cos(t*.004)*1.5,2.2,0,0,Math.PI*2);g.stroke();
  g.strokeStyle='#c9964e';g.lineWidth=2.4;g.beginPath();g.moveTo(-18,12);g.lineTo(-17,22);g.lineTo(-20,33);g.moveTo(-6,13);g.lineTo(-4,23);g.lineTo(-3,32);g.stroke();
  g.lineWidth=1.6;g.beginPath();g.moveTo(-20,33);g.lineTo(-27,35);g.moveTo(-20,33);g.lineTo(-15,35);g.moveTo(-3,32);g.lineTo(-9,34);g.moveTo(-3,32);g.lineTo(3,34);g.stroke();
  g.fillStyle='#8497a3';g.beginPath();g.moveTo(-26,-2);g.quadraticCurveTo(-42,2,-47,11);g.quadraticCurveTo(-34,11,-24,8);g.closePath();g.fill();
  const bodyG=g.createLinearGradient(-30,-12,6,16);bodyG.addColorStop(0,'#cfdadf');bodyG.addColorStop(.55,'#a4b6bf');bodyG.addColorStop(1,'#788d99');
  g.fillStyle=bodyG;g.beginPath();g.ellipse(-13,2,21,12.5,-.28,0,Math.PI*2);g.fill();
  g.fillStyle='rgba(247,245,238,.88)';g.beginPath();g.ellipse(-6,8,13,6,-.2,0,Math.PI*2);g.fill();
  g.fillStyle='#6f8491';g.beginPath();g.ellipse(-16,2,16,8.5,-.3,0,Math.PI*2);g.fill();
  g.fillStyle='#8fa3af';for(let i=0;i<3;i++){g.beginPath();g.ellipse(-21+i*6,1+i*1.6,7,4,-.35,0,Math.PI*2);g.fill();}
  g.fillStyle='#27323a';g.beginPath();g.moveTo(-28,3);g.lineTo(-41,9);g.lineTo(-38,3);g.lineTo(-42,-1);g.lineTo(-29,-1);g.closePath();g.fill();
  g.strokeStyle='#f6f3ea';g.lineWidth=7;g.beginPath();g.moveTo(-3,-5);g.bezierCurveTo(-15,-12,6,-12,-1,-20);g.bezierCurveTo(-4,-24,4+sway*.3,-25,6+sway,-27);g.stroke();
  g.strokeStyle='rgba(75,92,102,.5)';g.lineWidth=1.2;g.setLineDash([2,3]);g.beginPath();g.moveTo(-2,-7);g.bezierCurveTo(-8,-11,2,-13,-1,-19);g.stroke();g.setLineDash([]);
  g.fillStyle='#fbf8f1';g.beginPath();g.ellipse(8+sway,-27,8,6.5,-.1,0,Math.PI*2);g.fill();
  g.strokeStyle='#27323a';g.lineWidth=3;g.beginPath();g.moveTo(10+sway,-30.5);g.quadraticCurveTo(sway,-33.5,-14,-31);g.stroke();
  g.lineWidth=1.6;g.beginPath();g.moveTo(5+sway,-30.5);g.quadraticCurveTo(-4,-36,-19,-37);g.stroke();
  g.fillStyle='#f2b13d';g.beginPath();g.moveTo(14+sway,-29);g.lineTo(41+sway*.5,-22.5);g.lineTo(14+sway,-23);g.closePath();g.fill();
  g.fillStyle='#d98b2b';g.beginPath();g.moveTo(14+sway,-25.2);g.lineTo(39+sway*.5,-22.6);g.lineTo(14+sway,-23);g.closePath();g.fill();
  g.fillStyle='#f7d44a';g.beginPath();g.arc(11+sway,-28,2.7,0,Math.PI*2);g.fill();
  g.fillStyle='#1f2a33';g.beginPath();g.arc(11.6+sway,-28,1.4,0,Math.PI*2);g.fill();
  g.fillStyle='rgba(255,255,255,.9)';g.beginPath();g.arc(12.1+sway,-28.6,.55,0,Math.PI*2);g.fill();
  g.restore();
}
// Distant heron in flight (same species, silhouette only), used as living background.
function drawFlyingHeron(g,x,y,s,phase,alpha=.85){
  const flap=Math.sin(phase),tip=-15*flap;
  g.save();g.translate(x,y);g.scale(s,s);g.globalAlpha=alpha;g.lineCap='round';
  g.fillStyle='#3d5160';g.strokeStyle='#3d5160';
  g.beginPath();g.ellipse(0,0,13,4,-.05,0,Math.PI*2);g.fill();
  g.lineWidth=3;g.beginPath();g.moveTo(10,-1);g.quadraticCurveTo(15,-4,18,-2);g.stroke();
  g.fillStyle='#d9a24a';g.beginPath();g.moveTo(18,-3);g.lineTo(27,-1);g.lineTo(18,-.2);g.closePath();g.fill();
  g.strokeStyle='#8a7a55';g.lineWidth=1.2;g.beginPath();g.moveTo(-12,1);g.lineTo(-31,3);g.stroke();
  g.fillStyle='#34495a';
  g.beginPath();g.moveTo(5,-1);g.quadraticCurveTo(-3,tip*.8-3,-23,tip);g.quadraticCurveTo(-8,tip*.3+4,-8,2);g.closePath();g.fill();
  g.fillStyle='#4a6070';
  g.beginPath();g.moveTo(3,0);g.quadraticCurveTo(-6,-tip*.45+4,-20,-tip*.5+6);g.quadraticCurveTo(-8,3,-6,3);g.closePath();g.fill();
  g.restore();
}
function drawSoftCloud(g,x,y,s,color,alpha){
  g.save();g.translate(x,y);g.scale(s,s);g.globalAlpha=alpha;g.fillStyle=color;
  g.beginPath();g.arc(0,8,17,Math.PI,0);g.arc(18,0,22,Math.PI,0);g.arc(39,8,16,Math.PI,0);g.lineTo(55,16);g.lineTo(-17,16);g.closePath();g.fill();
  g.fillStyle='rgba(120,150,175,.16)';g.beginPath();g.ellipse(19,14,34,4,0,0,Math.PI*2);g.fill();
  g.restore();
}
const HERO_MOTHER='#f8efd9';
function drawDuck(x,y,s=1,feather='#fff3d8'){
ctx.save();ctx.translate(x,y);ctx.scale(s,s);
const body=ctx.createLinearGradient(-34,-34,38,26);body.addColorStop(0,'#fffef6');body.addColorStop(.48,feather);body.addColorStop(1,'#d9c79f');
const wing=ctx.createLinearGradient(-17,-18,24,20);wing.addColorStop(0,'#fff5d8');wing.addColorStop(.6,'#f1d99d');wing.addColorStop(1,'#d4b675');
const swim=performance.now()*.0032,ring=(swim%1);ctx.strokeStyle='rgba(236,255,250,'+(.34*(1-ring)).toFixed(3)+')';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(0,25,58+ring*22,9+ring*4,0,0,Math.PI*2);ctx.stroke();ctx.fillStyle='rgba(255,243,200,.10)';ctx.beginPath();ctx.ellipse(0,38,40,6,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='rgba(12,75,94,.22)';ctx.beginPath();ctx.ellipse(2,25,53,10,0,0,Math.PI*2);ctx.fill();ctx.translate(0,Math.sin(swim*Math.PI*2)*1.2);
ctx.strokeStyle='rgba(226,255,248,.72)';ctx.lineWidth=2.5;ctx.beginPath();ctx.ellipse(0,24,61,8,.02,.08,Math.PI-.08);ctx.stroke();
ctx.strokeStyle='rgba(232,255,250,.58)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-60,29);ctx.quadraticCurveTo(-42,25,-25,29);ctx.moveTo(30,29);ctx.quadraticCurveTo(48,25,65,29);ctx.stroke();
ctx.fillStyle=body;ctx.beginPath();ctx.moveTo(-39,-7);ctx.quadraticCurveTo(-53,-24,-44,-30);ctx.quadraticCurveTo(-29,-27,-23,-17);ctx.ellipse(-5,-1,40,27,-.08,0,Math.PI*2);ctx.fill();
ctx.fillStyle='#d7bd8d';ctx.beginPath();ctx.moveTo(-43,-14);ctx.quadraticCurveTo(-55,-18,-53,-29);ctx.quadraticCurveTo(-41,-25,-34,-17);ctx.closePath();ctx.fill();
ctx.fillStyle=body;ctx.beginPath();ctx.ellipse(18,-29,24,25,-.06,0,Math.PI*2);ctx.fill();
ctx.fillStyle='rgba(255,255,255,.48)';ctx.beginPath();ctx.ellipse(11,-43,11,7,-.5,0,Math.PI*2);ctx.fill();
ctx.fillStyle=wing;ctx.beginPath();ctx.ellipse(-9,2,27,17,-.18,0,Math.PI*2);ctx.fill();
ctx.strokeStyle='rgba(177,139,79,.36)';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(-25,-4);ctx.quadraticCurveTo(-11,8,4,9);ctx.moveTo(-21,2);ctx.quadraticCurveTo(-10,14,2,14);ctx.stroke();
ctx.fillStyle='#f5e4bd';ctx.beginPath();ctx.ellipse(13,10,23,12,.1,0,Math.PI*2);ctx.fill();
ctx.fillStyle='#ffbd62';ctx.beginPath();ctx.moveTo(37,-18);ctx.quadraticCurveTo(53,-18,64,-12);ctx.quadraticCurveTo(55,-5,37,-8);ctx.quadraticCurveTo(41,-12,37,-18);ctx.fill();
ctx.strokeStyle='#d87535';ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(41,-12);ctx.quadraticCurveTo(51,-10,60,-11);ctx.stroke();
ctx.fillStyle='#253342';ctx.beginPath();ctx.ellipse(27,-35,3.4,4.5,-.15,0,Math.PI*2);ctx.fill();
ctx.fillStyle='rgba(255,255,255,.95)';ctx.beginPath();ctx.arc(28,-37,1.3,0,Math.PI*2);ctx.fill();
ctx.fillStyle='rgba(240,143,117,.38)';ctx.beginPath();ctx.ellipse(34,-24,5,3,0,0,Math.PI*2);ctx.fill();
ctx.fillStyle='#f2dfb8';ctx.beginPath();ctx.moveTo(4,-49);ctx.quadraticCurveTo(9,-59,16,-52);ctx.quadraticCurveTo(22,-57,25,-48);ctx.closePath();ctx.fill();
ctx.strokeStyle='rgba(255,255,255,.7)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-1,-18);ctx.quadraticCurveTo(-8,-22,-16,-18);ctx.stroke();
ctx.fillStyle='#f39a42';ctx.beginPath();ctx.ellipse(-8,22,10,3.5,-.1,0,Math.PI*2);ctx.ellipse(13,22,10,3.5,.08,0,Math.PI*2);ctx.fill();
// Belly shade, tail and wing feather tips, warm rim light and baby down.
ctx.fillStyle='rgba(190,150,86,.2)';ctx.beginPath();ctx.ellipse(8,16,26,8,.08,0,Math.PI*2);ctx.fill();
ctx.fillStyle='#e9d6a8';ctx.beginPath();ctx.moveTo(-42,-10);ctx.quadraticCurveTo(-60,-14,-58,-24);ctx.quadraticCurveTo(-52,-18,-44,-18);ctx.closePath();ctx.fill();
ctx.strokeStyle='rgba(165,125,70,.45)';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(-46,-13);ctx.lineTo(-56,-21);ctx.stroke();
ctx.fillStyle='#e6cf98';for(let f=0;f<4;f++){ctx.beginPath();ctx.ellipse(-26+f*5,13-f*.6,6,3,-.3,0,Math.PI*2);ctx.fill();}
ctx.fillStyle='rgba(255,236,190,.55)';ctx.beginPath();ctx.ellipse(30,-8,16,2.4,.3,0,Math.PI*2);ctx.fill();
ctx.fillStyle='rgba(255,255,255,.55)';ctx.beginPath();ctx.ellipse(21,-33,2.4,1.6,-.4,0,Math.PI*2);ctx.fill();
ctx.strokeStyle='rgba(120,80,50,.5)';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(22,-41);ctx.quadraticCurveTo(28,-45,33,-41);ctx.stroke();
if(s<.8){ctx.fillStyle='rgba(255,246,196,.9)';for(const q of [[-4,-55],[2,-58],[9,-56],[-12,-8],[-20,-2],[-6,8]]){ctx.beginPath();ctx.arc(q[0],q[1],3.2,0,Math.PI*2);ctx.fill();}}
// Feather grooves and soft rim lighting give the Hero duck a more dimensional finish.
ctx.strokeStyle='rgba(164,126,72,.28)';ctx.lineWidth=1.35;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-27,-2);ctx.quadraticCurveTo(-13,-10,2,-5);ctx.moveTo(-24,5);ctx.quadraticCurveTo(-10,-1,4,5);ctx.moveTo(-19,11);ctx.quadraticCurveTo(-7,5,5,11);ctx.stroke();
ctx.strokeStyle='rgba(255,255,255,.68)';ctx.lineWidth=2;ctx.beginPath();ctx.arc(-5,-1,36,3.7,5.45);ctx.stroke();
ctx.fillStyle='rgba(255,255,255,.24)';ctx.beginPath();ctx.ellipse(9,-53,8,3,-.5,0,Math.PI*2);ctx.fill();
ctx.restore();
}
function drawHeroBaby(x,y,s=1){
  ctx.save();ctx.translate(x,y);ctx.scale(s,s);
  const bob=Math.sin(performance.now()*.004)*1.2;
  ctx.fillStyle='rgba(12,75,94,.2)';ctx.beginPath();ctx.ellipse(0,20,26,5,0,0,Math.PI*2);ctx.fill();
  ctx.translate(0,bob);
  ctx.fillStyle='#ffd65e';ctx.beginPath();ctx.ellipse(-16,4,8,6,-.3,0,Math.PI*2);ctx.fill();
  const body=ctx.createLinearGradient(-20,-10,20,20);body.addColorStop(0,'#ffe99a');body.addColorStop(1,'#e8ad3c');
  ctx.fillStyle=body;ctx.beginPath();ctx.ellipse(0,6,22,14,-.05,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#fff7d9';ctx.beginPath();ctx.ellipse(4,11,13,7,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#f8c84f';ctx.beginPath();ctx.ellipse(-3,2,11,6,-.2,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#ffdf75';ctx.beginPath();ctx.arc(14,-10,13,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#fff0ad';ctx.beginPath();ctx.ellipse(11,-16,6,3,-.3,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#ff9f3f';ctx.beginPath();ctx.moveTo(24,-11);ctx.quadraticCurveTo(33,-10,34,-7);ctx.quadraticCurveTo(28,-4,24,-5);ctx.closePath();ctx.fill();
  ctx.fillStyle='#22313f';ctx.beginPath();ctx.arc(17,-12,2.2,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(17.7,-12.8,.7,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='rgba(240,143,117,.4)';ctx.beginPath();ctx.ellipse(20,-6,3,2,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#f39a42';ctx.beginPath();ctx.ellipse(-2,18,5,2,0,0,Math.PI*2);ctx.ellipse(8,18,5,2,0,0,Math.PI*2);ctx.fill();
  ctx.restore();
}
const FISH={
  clown:{body:'#ff8a3d',belly:'#ffd9a8',tail:'#ff8a3d',rx:22,ry:14,fork:true,stripes:true},
  tang:{body:'#3e8bd6',belly:'#bfe3ff',tail:'#ffd34e',rx:22,ry:12,fork:true},
  golden:{body:'#ffd34e',belly:'#fff3b8',tail:'#f0a53a',rx:20,ry:16,fork:false},
  puffer:{body:'#d7c46a',belly:'#fff4c4',tail:'#b9a24a',rx:17,ry:16,fork:false,spikes:true},
  catfish:{body:'#8b9aa6',belly:'#dfe6ea',tail:'#6d7c88',rx:28,ry:10,fork:true,whiskers:true}
};
function drawFish(v){
  const f=FISH[v]||FISH.golden;
  ctx.fillStyle=f.tail;ctx.beginPath();
  if(f.fork){ctx.moveTo(-f.rx+4,0);ctx.lineTo(-f.rx-14,-13);ctx.quadraticCurveTo(-f.rx-6,0,-f.rx-14,13);ctx.closePath();}
  else ctx.arc(-f.rx-2,0,8,0,Math.PI*2);
  ctx.fill();
  const g=ctx.createLinearGradient(0,-f.ry,0,f.ry);g.addColorStop(0,f.body);g.addColorStop(1,f.belly);
  ctx.fillStyle=g;ctx.beginPath();ctx.ellipse(0,0,f.rx,f.ry,0,0,Math.PI*2);ctx.fill();
  if(f.stripes){ctx.fillStyle='#fff7ec';for(const x of [-6,8]){ctx.beginPath();ctx.ellipse(x,0,3.2,f.ry-2,0,0,Math.PI*2);ctx.fill();}}
  if(f.spikes){ctx.strokeStyle='#8c7a33';ctx.lineWidth=1.6;for(let a=0;a<8;a++){const ang=a*Math.PI/4;ctx.beginPath();ctx.moveTo(Math.cos(ang)*f.rx*.85,Math.sin(ang)*f.ry*.85);ctx.lineTo(Math.cos(ang)*(f.rx+5),Math.sin(ang)*(f.ry+5));ctx.stroke();}}
  if(f.whiskers){ctx.strokeStyle='rgba(60,70,80,.7)';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(f.rx-4,2);ctx.quadraticCurveTo(f.rx+6,6,f.rx+8,12);ctx.moveTo(f.rx-4,-1);ctx.quadraticCurveTo(f.rx+6,-3,f.rx+8,-8);ctx.stroke();}
  ctx.fillStyle='#23394c';ctx.beginPath();ctx.arc(f.rx-7,-3,2.4,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(f.rx-6.2,-3.8,.9,0,Math.PI*2);ctx.fill();
}
function drawBoat(v){
  ctx.fillStyle='rgba(11,70,92,.18)';ctx.beginPath();ctx.ellipse(0,18,39,7,0,0,Math.PI*2);ctx.fill();
  if(v==='sail'){
    ctx.fillStyle='#2f7f88';ctx.beginPath();ctx.moveTo(-34,-4);ctx.lineTo(34,-4);ctx.lineTo(22,17);ctx.quadraticCurveTo(0,24,-22,17);ctx.closePath();ctx.fill();
    ctx.strokeStyle='#5b4030';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(0,-4);ctx.lineTo(0,-50);ctx.stroke();
    ctx.fillStyle='#fffaf0';ctx.beginPath();ctx.moveTo(2,-48);ctx.quadraticCurveTo(26,-26,24,-6);ctx.lineTo(2,-6);ctx.closePath();ctx.fill();
    ctx.fillStyle='#ffd34e';ctx.beginPath();ctx.moveTo(-2,-40);ctx.quadraticCurveTo(-14,-22,-16,-6);ctx.lineTo(-2,-6);ctx.closePath();ctx.fill();
    ctx.fillStyle='#ff765f';ctx.beginPath();ctx.moveTo(0,-50);ctx.lineTo(9,-46);ctx.lineTo(0,-42);ctx.closePath();ctx.fill();
  }else if(v==='canoe'){
    const hull=ctx.createLinearGradient(0,-14,0,20);hull.addColorStop(0,'#c98a52');hull.addColorStop(1,'#7b4a2c');ctx.fillStyle=hull;
    ctx.beginPath();ctx.moveTo(-42,-6);ctx.quadraticCurveTo(0,-14,42,-6);ctx.quadraticCurveTo(20,20,0,20);ctx.quadraticCurveTo(-20,20,-42,-6);ctx.closePath();ctx.fill();
    ctx.strokeStyle='rgba(255,230,190,.5)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-34,-4);ctx.quadraticCurveTo(0,-9,34,-4);ctx.stroke();
    ctx.strokeStyle='#e8c48c';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(-18,4);ctx.lineTo(18,-6);ctx.stroke();
  }else if(v==='fishing'){
    const hull=ctx.createLinearGradient(0,0,0,27);hull.addColorStop(0,'#5fa3d8');hull.addColorStop(1,'#2b5f96');ctx.fillStyle=hull;
    ctx.beginPath();ctx.moveTo(-36,-4);ctx.lineTo(36,-4);ctx.lineTo(26,18);ctx.quadraticCurveTo(0,24,-26,18);ctx.closePath();ctx.fill();
    ctx.fillStyle='#fff';ctx.fillRect(-18,-18,24,14);ctx.fillStyle='#9ed3cb';ctx.fillRect(-13,-14,7,7);
    ctx.fillStyle='#e0523f';ctx.fillRect(-20,-22,28,5);
    ctx.strokeStyle='#5b4030';ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(14,-4);ctx.lineTo(14,-34);ctx.lineTo(36,-20);ctx.stroke();
  }else if(v==='raft'){
    ctx.fillStyle='#b98252';[-22,0,22].forEach(x=>{ctx.beginPath();ctx.ellipse(x,0,11,22,0,0,Math.PI*2);ctx.fill();});
    ctx.strokeStyle='#6e4a31';ctx.lineWidth=2;[-22,0,22].forEach(x=>{ctx.beginPath();ctx.moveTo(x-6,-12);ctx.lineTo(x+6,-12);ctx.moveTo(x-6,8);ctx.lineTo(x+6,8);ctx.stroke();});
    ctx.fillStyle='#ffd34e';ctx.fillRect(-2,-28,4,26);ctx.fillStyle='#ff765f';ctx.beginPath();ctx.moveTo(2,-28);ctx.lineTo(20,-23);ctx.lineTo(2,-18);ctx.closePath();ctx.fill();
  }else{
    const hull=ctx.createLinearGradient(0,0,0,27);hull.addColorStop(0,'#ff9a72');hull.addColorStop(1,'#b64f4e');ctx.fillStyle=hull;
    ctx.beginPath();ctx.moveTo(-38,-4);ctx.lineTo(36,-4);ctx.lineTo(24,19);ctx.quadraticCurveTo(0,27,-24,19);ctx.closePath();ctx.fill();
    ctx.fillStyle='#fff3d7';ctx.beginPath();ctx.moveTo(-20,-22);ctx.lineTo(20,-22);ctx.lineTo(20,-2);ctx.lineTo(-20,-2);ctx.closePath();ctx.fill();
    ctx.fillStyle='#9ed3cb';ctx.fillRect(-12,-17,11,10);ctx.fillRect(3,-17,11,10);
    ctx.fillStyle='#d87554';ctx.fillRect(-25,-27,50,6);
    ctx.strokeStyle='#704a37';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(0,-27);ctx.lineTo(0,-42);ctx.stroke();
    ctx.fillStyle='#ffe4a7';ctx.beginPath();ctx.moveTo(1,-41);ctx.lineTo(19,-34);ctx.lineTo(1,-28);ctx.closePath();ctx.fill();
  }
}
function drawRock(v){
  const one=(x,y,r,c)=>{
    ctx.fillStyle='rgba(8,64,80,.2)';ctx.beginPath();ctx.ellipse(x,y+r*.7,r*1.1,r*.3,0,0,Math.PI*2);ctx.fill();
    const g=ctx.createLinearGradient(x-r,y-r,x+r,y+r);g.addColorStop(0,'#d6d8cf');g.addColorStop(1,c);ctx.fillStyle=g;
    ctx.beginPath();ctx.moveTo(x-r,y+r*.4);ctx.lineTo(x-r*.7,y-r*.6);ctx.lineTo(x+r*.2,y-r);ctx.lineTo(x+r*.9,y-r*.4);ctx.lineTo(x+r,y+r*.4);ctx.quadraticCurveTo(x,y+r*.8,x-r,y+r*.4);ctx.closePath();ctx.fill();
  };
  if(v==='pair'){one(-14,2,15,'#8e9a98');one(16,8,11,'#7b8886');}
  else if(v==='mossy'){one(0,0,24,'#7f8f7a');ctx.fillStyle='#4f9a5c';ctx.beginPath();ctx.ellipse(-4,-16,14,5,0,0,Math.PI*2);ctx.fill();}
  else one(0,0,22,'#8e9a98');
}
function drawBottle(v){
  const c=v==='plastic'?['#8fd0ff','#3c7fc4']:['#aee0cf','#3f8f6e'];
  ctx.save();ctx.rotate(v==='plastic'?-.35:.3);
  ctx.fillStyle='rgba(8,64,80,.18)';ctx.beginPath();ctx.ellipse(0,16,30,5,0,0,Math.PI*2);ctx.fill();
  const g=ctx.createLinearGradient(0,-12,0,12);g.addColorStop(0,c[0]);g.addColorStop(1,c[1]);ctx.fillStyle=g;
  ctx.beginPath();ctx.moveTo(-30,-8);ctx.lineTo(-30,8);ctx.quadraticCurveTo(-30,12,-26,12);ctx.lineTo(10,12);ctx.quadraticCurveTo(14,12,22,6);ctx.lineTo(22,-5);ctx.quadraticCurveTo(14,-12,-26,-12);ctx.quadraticCurveTo(-30,-12,-30,-8);ctx.closePath();ctx.fill();
  ctx.fillRect(22,-4,10,8);
  ctx.fillStyle=v==='plastic'?'#f66d57':'#c9ccc6';ctx.fillRect(30,-5,4,10);
  ctx.fillStyle='rgba(255,255,255,.7)';ctx.fillRect(-14,-9,14,18);
  ctx.restore();
}
function drawTire(){
  ctx.fillStyle='rgba(8,64,80,.2)';ctx.beginPath();ctx.ellipse(2,20,28,6,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#2b2f36';ctx.beginPath();ctx.arc(0,0,22,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#4d5560';ctx.beginPath();ctx.arc(0,0,13,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#5f8ba8';ctx.beginPath();ctx.arc(0,0,6,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='rgba(255,255,255,.12)';ctx.lineWidth=2;ctx.beginPath();ctx.arc(0,0,17,.2,1.2);ctx.stroke();ctx.beginPath();ctx.arc(0,0,17,3.3,4.3);ctx.stroke();
}
function drawTurtle(v){
  const shell=v==='red'?['#c9703c','#7a3d20']:['#5f9a4e','#2f5d35'];
  ctx.fillStyle='rgba(8,64,80,.18)';ctx.beginPath();ctx.ellipse(2,14,30,9,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#8cb86a';ctx.beginPath();ctx.ellipse(-26,-14,7,5,-.4,0,Math.PI*2);ctx.ellipse(26,-14,7,5,.4,0,Math.PI*2);ctx.ellipse(-22,14,7,5,.4,0,Math.PI*2);ctx.ellipse(22,14,7,5,-.4,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#9cc97a';ctx.beginPath();ctx.ellipse(33,0,7,6,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#23394c';ctx.beginPath();ctx.arc(36,-2,1.6,0,Math.PI*2);ctx.fill();
  const g=ctx.createRadialGradient(-4,-4,4,0,0,28);g.addColorStop(0,shell[0]);g.addColorStop(1,shell[1]);ctx.fillStyle=g;
  ctx.beginPath();ctx.ellipse(0,0,24,18,0,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='rgba(255,240,200,.35)';ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(0,0,11,0,Math.PI*2);ctx.stroke();
  ctx.beginPath();ctx.moveTo(-11,0);ctx.lineTo(-22,-6);ctx.moveTo(11,0);ctx.lineTo(22,-6);ctx.moveTo(0,-11);ctx.lineTo(0,-17);ctx.moveTo(0,11);ctx.lineTo(0,17);ctx.stroke();
}
function object(o){
  ctx.save();ctx.translate(o.x,o.y);ctx.scale(o.scale||1,o.scale||1);
  if(o.type==='baby'){drawHeroBaby(0,0,.8);}
  else if(o.type==='star'){
    ctx.shadowColor='rgba(255,206,73,.52)';ctx.shadowBlur=12;ctx.fillStyle='#ffe77b';ctx.beginPath();
    for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?10:23;ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);}ctx.closePath();ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle='#fff9d8';ctx.lineWidth=2;ctx.stroke();
  }else if(o.type==='shield'){
    ctx.shadowColor='rgba(177,251,245,.6)';ctx.shadowBlur=12;const g=ctx.createLinearGradient(-20,-24,20,24);g.addColorStop(0,'rgba(231,255,251,.9)');g.addColorStop(1,'rgba(78,199,216,.35)');ctx.fillStyle=g;ctx.beginPath();ctx.arc(0,0,23,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle='#dfffff';ctx.lineWidth=3;ctx.stroke();ctx.fillStyle='#fff';ctx.font='bold 19px sans-serif';ctx.textAlign='center';ctx.fillText('✦',0,7);
  }else if(o.type==='log'){
    ctx.rotate(.12);const g=ctx.createLinearGradient(0,-15,0,18);g.addColorStop(0,'#c58a58');g.addColorStop(.45,'#8c5839');g.addColorStop(1,'#5d3d2e');ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(-37,-13);ctx.quadraticCurveTo(-40,-13,-40,0);ctx.quadraticCurveTo(-40,13,-30,13);ctx.lineTo(30,13);ctx.quadraticCurveTo(40,13,40,0);ctx.quadraticCurveTo(40,-13,30,-13);ctx.closePath();ctx.fill();
    ctx.fillStyle='#d6a16c';ctx.beginPath();ctx.ellipse(-34,0,9,13,0,0,Math.PI*2);ctx.ellipse(34,0,9,13,0,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#875536';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(-34,0,5,8,0,0,Math.PI*2);ctx.moveTo(-13,-8);ctx.quadraticCurveTo(-5,0,-12,8);ctx.moveTo(10,-8);ctx.quadraticCurveTo(18,0,11,8);ctx.stroke();
  }else if(o.type==='lily'){
    ctx.fillStyle='#287f58';ctx.beginPath();ctx.ellipse(0,6,25,13,-.12,0,Math.PI*2);ctx.fill();ctx.fillStyle='#4ab477';ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,23,.32,Math.PI*2-.32);ctx.closePath();ctx.fill();ctx.strokeStyle='rgba(25,106,65,.65)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-20);ctx.stroke();
    for(let i=0;i<6;i++){const a=i*Math.PI/3;ctx.fillStyle=i%2?'#ff9db3':'#fff0d6';ctx.beginPath();ctx.ellipse(Math.cos(a)*7,Math.sin(a)*7-4,5,9,a,0,Math.PI*2);ctx.fill();}ctx.fillStyle='#f0bb48';ctx.beginPath();ctx.arc(0,-4,4,0,Math.PI*2);ctx.fill();
  }else if(o.type==='fish'){drawFish(o.variant);
  }else if(o.type==='boat'){drawBoat(o.variant);
  }else if(o.type==='rock'){drawRock(o.variant);
  }else if(o.type==='bottle'){drawBottle(o.variant);
  }else if(o.type==='tire'){drawTire();
  }else if(o.type==='turtle'){drawTurtle(o.variant);
  }else if(o.type==='crab'){
    ctx.strokeStyle='#b74b45';ctx.lineWidth=5;ctx.lineCap='round';for(let side of [-1,1]){for(let i=0;i<3;i++){const x=side*(8+i*5);ctx.beginPath();ctx.moveTo(x,7);ctx.lineTo(x+side*(10+i*3),17);ctx.stroke();}ctx.beginPath();ctx.moveTo(side*13,-4);ctx.quadraticCurveTo(side*26,-17,side*30,-23);ctx.stroke();ctx.fillStyle='#f47a61';ctx.beginPath();ctx.arc(side*31,-25,7,0,Math.PI*2);ctx.fill();}
    const shell=ctx.createLinearGradient(-15,-17,12,18);shell.addColorStop(0,'#ffad76');shell.addColorStop(.55,'#ee6a57');shell.addColorStop(1,'#b94c4b');ctx.fillStyle=shell;ctx.beginPath();ctx.ellipse(0,3,21,15,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(-7,-12,4,0,Math.PI*2);ctx.arc(7,-12,4,0,Math.PI*2);ctx.fill();ctx.fillStyle='#283745';ctx.beginPath();ctx.arc(-7,-12,1.8,0,Math.PI*2);ctx.arc(7,-12,1.8,0,Math.PI*2);ctx.fill();
  }else if(o.type==='heron'){drawHeron(ctx,performance.now());
  }else if(o.type==='otter'){
    const now=performance.now(),bob=Math.sin(now*.004+o.laneIndex)*1.3;ctx.translate(0,bob);
    ctx.fillStyle='rgba(12,75,94,.2)';ctx.beginPath();ctx.ellipse(0,21,40,6,0,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='rgba(232,255,250,'+(.4+Math.sin(now*.004)*.1)+')';ctx.lineWidth=1.8;ctx.beginPath();ctx.ellipse(0,20,36+Math.sin(now*.004)*2,5,0,.1,Math.PI-.1);ctx.stroke();
    ctx.strokeStyle='#5a4033';ctx.lineWidth=9;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-24,7);ctx.quadraticCurveTo(-41,13,-45,-1);ctx.stroke();
    ctx.strokeStyle='rgba(255,226,190,.22)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-26,4);ctx.quadraticCurveTo(-38,8,-41,-1);ctx.stroke();
    const fur=ctx.createLinearGradient(-22,-22,24,20);fur.addColorStop(0,'#bf9068');fur.addColorStop(.55,'#85593f');fur.addColorStop(1,'#4e382f');
    ctx.fillStyle=fur;ctx.beginPath();ctx.ellipse(-2,5,27,16,-.12,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#e9cfae';ctx.beginPath();ctx.ellipse(3,11,17,7.5,-.08,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='rgba(255,226,190,.3)';ctx.lineWidth=1.3;ctx.beginPath();for(let n=0;n<5;n++){ctx.moveTo(-18+n*8,-3);ctx.quadraticCurveTo(-15+n*8,-7,-12+n*8,-4);}ctx.stroke();
    ctx.fillStyle=fur;ctx.beginPath();ctx.arc(17,-10,13,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#6b4934';ctx.beginPath();blob(ctx,10,-21,5);blob(ctx,22,-22,5);ctx.fill();
    ctx.fillStyle='#e0a58f';ctx.beginPath();ctx.arc(10,-21,2,0,Math.PI*2);ctx.arc(22,-22,2,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#ecd2b0';ctx.beginPath();ctx.ellipse(24,-5,9.5,6.5,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#2b3035';ctx.beginPath();ctx.ellipse(30,-8,2.8,2.1,0,0,Math.PI*2);ctx.fill();
    ctx.beginPath();ctx.arc(19,-13,2.4,0,Math.PI*2);ctx.fill();ctx.fillStyle='rgba(255,255,255,.92)';ctx.beginPath();ctx.arc(19.8,-13.9,.9,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='rgba(60,40,32,.7)';ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(27,-4);ctx.lineTo(37,-6);ctx.moveTo(27,-2);ctx.lineTo(37,0);ctx.moveTo(26,-4);ctx.quadraticCurveTo(25,0,21,0);ctx.stroke();
    ctx.fillStyle='#7a523a';ctx.beginPath();ctx.ellipse(8,18,7,3.5,0,0,Math.PI*2);ctx.ellipse(-12,19,7,3.5,0,0,Math.PI*2);ctx.fill();
  }else if(o.type==='net'){
    ctx.shadowColor='rgba(0,0,0,.15)';ctx.shadowBlur=6;ctx.strokeStyle='#e7d7b4';ctx.lineWidth=5;ctx.beginPath();ctx.arc(0,0,25,0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0;ctx.strokeStyle='rgba(119,104,83,.8)';ctx.lineWidth=1.5;for(let i=-16;i<=16;i+=8){ctx.beginPath();ctx.moveTo(i,-19);ctx.lineTo(i,19);ctx.moveTo(-19,i);ctx.lineTo(19,i);ctx.stroke();}
  }else if(o.type==='whirlpool'){
    for(let r=29;r>4;r-=7){ctx.strokeStyle='rgba(210,249,245,'+(.28+(29-r)/45)+')';ctx.lineWidth=5;ctx.beginPath();ctx.arc(0,0,r,.28,Math.PI*1.88);ctx.stroke();}ctx.fillStyle='rgba(17,91,126,.22)';ctx.beginPath();ctx.arc(0,0,7,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}
function addObject(){const current=level(),roll=Math.random();let type;if(elapsed>=nextDuckAt){type='baby';nextDuckAt=elapsed+(gameMode==='coleccion'?5200:9000)+Math.random()*(gameMode==='coleccion'?1800:7000)}else if(roll<.09)type='star';else if(roll<.15)type='shield';else type=current.enemy[Math.floor(Math.random()*current.enemy.length)];const variants={boat:['rowboat','sail','canoe','fishing','raft'],fish:['clown','tang','golden','puffer','catfish'],rock:['gray','mossy','pair'],bottle:['glass','plastic'],turtle:['green','red']};const pool=variants[type];const variant=pool?pool[Math.floor(Math.random()*pool.length)]:null;const laneIndex=Math.floor(Math.random()*5);objects.push({laneIndex,x:laneX(laneIndex,HORIZON_Y+8),y:HORIZON_Y+8,type,variant,scale:depthScale(HORIZON_Y+8)});}
function collect(o){if(o.type==='baby'){combo=elapsed-lastRescueAt<18000?Math.min(combo+1,5):1;lastRescueAt=elapsed;rescued++;score+=150*combo;sounds.effect('rescue');}else if(o.type==='star'){score+=250*combo;sounds.effect('star');}else if(o.type==='shield'){shield=1;sounds.effect('shield');}else if(shield){shield=0;combo=1;sounds.effect('blocked');}else{lives--;combo=1;sounds.effect('hit');if(!lives)endGame(false);}}
const atmosphere={
 rio:{sky0:'#86dcf0',sky1:'#e3f7de',far:'#89c691',near:'#6eae79',tree:'#3f9a62',trunk:'#7a5a3e',deep:'#238eae'},
 atardecer:{sky0:'#ef8a6b',sky1:'#ffe0a0',far:'#c98d66',near:'#a96b4f',tree:'#8a6a3c',trunk:'#5e4030',deep:'#7a4a64'},
 pantano:{sky0:'#a3cdae',sky1:'#dfeccd',far:'#6f9d68',near:'#547f55',tree:'#2f6b4a',trunk:'#4b3a2c',deep:'#245f62'},
 noche:{sky0:'#0c1f43',sky1:'#3f518e',far:'#21425f',near:'#183550',tree:'#12304a',trunk:'#0d2234',deep:'#0b2f55'},
 cascada:{sky0:'#a5e6f3',sky1:'#effcff',far:'#7fc7b6',near:'#5fae9f',tree:'#3e9a86',trunk:'#6a5846',deep:'#1c86a0'}
};
// The route changes every 45 s; during the last 3 s the scenery blends into the next one.
function levelMix(){const i=(routeStart+Math.floor(elapsed/45000))%routes.length,x=Math.max(0,((elapsed%45000)-42000)/3000);return {a:routes[i],b:routes[(i+1)%routes.length],k:x*x*(3-2*x)};}
function drawTree(x,base,s,canopy,trunk,sway){
 ctx.save();ctx.translate(x,base);ctx.scale(s,s);
 ctx.fillStyle=trunk;ctx.fillRect(-3,-24,6,26);
 ctx.fillStyle=canopy;ctx.beginPath();blob(ctx,0,-36+sway,19);blob(ctx,-14,-27+sway*.6,14);blob(ctx,14,-28+sway*.6,15);ctx.fill();
 ctx.fillStyle='rgba(255,255,220,.15)';ctx.beginPath();blob(ctx,-5,-43+sway,10);ctx.fill();
 ctx.fillStyle='rgba(0,30,40,.12)';ctx.beginPath();ctx.ellipse(6,-22,16,8,0,0,Math.PI*2);ctx.fill();
 ctx.restore();
}
function drawRiver(t){
 const {a:cur,b:nxt,k}=levelMix(),A=atmosphere[cur.id],B=atmosphere[nxt.id];
 const wt=id=>(cur.id===id?1-k:0)+(nxt.id===id?k:0),wN=wt('noche'),wD=wt('atardecer'),wS=wt('pantano'),wC=wt('cascada'),wR=wt('rio');
 const col=(p,al=1)=>rgba(mixRgb(A[p],B[p],k),al);
 const wind=Math.sin(t*.0011);
 ctx.clearRect(0,0,GAME_WIDTH,GAME_HEIGHT);
 // ---- Sky ----
 const sky=ctx.createLinearGradient(0,0,0,HORIZON_Y);sky.addColorStop(0,col('sky0'));sky.addColorStop(1,col('sky1'));ctx.fillStyle=sky;ctx.fillRect(0,0,GAME_WIDTH,HORIZON_Y);
 if(wN>.01){for(let i=0;i<54;i++){const tw=.5+.5*Math.sin(t*.002+i*1.3);ctx.fillStyle=`rgba(255,247,205,${(.85*wN*tw).toFixed(3)})`;const sz=i%7===0?2.6:1.6;ctx.fillRect((i*89+13)%990,(i*47)%120,sz,sz);}}
 // Sun (low and orange at dusk) and moon.
 const sunY=58+wD*50,sunCol=rgba(mixRgb('#ffd65b','#ff8f4a',wD));
 ctx.save();ctx.globalAlpha=1-wN;
 const halo=ctx.createRadialGradient(830,sunY,10,830,sunY,125);halo.addColorStop(0,'rgba(255,238,172,.55)');halo.addColorStop(1,'rgba(255,238,172,0)');ctx.fillStyle=halo;ctx.fillRect(660,0,340,HORIZON_Y+30);
 ctx.fillStyle=sunCol;ctx.beginPath();ctx.arc(830,sunY,34+wD*7,0,Math.PI*2);ctx.fill();
 ctx.fillStyle='rgba(255,255,235,.35)';ctx.beginPath();ctx.arc(821,sunY-9,15,0,Math.PI*2);ctx.fill();ctx.restore();
 if(wN>.01){ctx.save();ctx.globalAlpha=wN;
  const mh=ctx.createRadialGradient(830,58,12,830,58,110);mh.addColorStop(0,'rgba(215,232,255,.42)');mh.addColorStop(1,'rgba(215,232,255,0)');ctx.fillStyle=mh;ctx.fillRect(700,0,260,HORIZON_Y);
  ctx.fillStyle='#f4f1da';ctx.beginPath();ctx.arc(830,58,27,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='rgba(176,184,170,.5)';ctx.beginPath();blob(ctx,821,50,5.5);blob(ctx,839,66,4);blob(ctx,834,48,3);ctx.fill();ctx.restore();}
 // Clouds drift with the wind; tinted by the time of day.
 const cloudCol=rgba(mixRgb(mixRgb('#fffdf5','#ffd0a8',wD),'#8f9fc6',wN));
 [[125,55,.9,.0065],[610,95,.68,.0045],[330,30,.55,.0085],[905,118,.5,.0055]].forEach(([bx,by,s,sp])=>drawSoftCloud(ctx,((bx+t*sp)%1260)-130,by,s,cloudCol,.94-.5*wN));
 // Herons crossing the sky, the same species that wades through the river.
 for(let i=0;i<3;i++){const x=((t*(.02+i*.004)+i*390)%1400)-180,y=34+i*30+Math.sin(t*.0008+i*2)*6;drawFlyingHeron(ctx,x,y,.78+i*.09,t*.0075+i*1.8,.8-.25*wN);}
 // ---- Cliffs (golden canyon) and waterfall rock ----
 if(wD>.01){[1,-1].forEach(side=>{ctx.save();ctx.globalAlpha=wD;if(side<0){ctx.translate(GAME_WIDTH,0);ctx.scale(-1,1);}
  const g=ctx.createLinearGradient(0,26,180,150);g.addColorStop(0,'#e7b073');g.addColorStop(.6,'#bb7452');g.addColorStop(1,'#8a4d43');ctx.fillStyle=g;
  ctx.beginPath();ctx.moveTo(0,22);ctx.lineTo(56,36);ctx.lineTo(76,18);ctx.lineTo(120,62);ctx.lineTo(150,76);ctx.lineTo(182,HORIZON_Y);ctx.lineTo(0,HORIZON_Y);ctx.closePath();ctx.fill();
  ctx.strokeStyle='rgba(255,226,170,.3)';ctx.lineWidth=2;for(let y=58;y<=128;y+=22){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(70+(y-40)*.9,y+6);ctx.stroke();}
  ctx.fillStyle='rgba(60,25,35,.18)';ctx.beginPath();ctx.moveTo(120,62);ctx.lineTo(150,76);ctx.lineTo(182,HORIZON_Y);ctx.lineTo(130,HORIZON_Y);ctx.closePath();ctx.fill();ctx.restore();});}
 if(wC>.01){ctx.save();ctx.globalAlpha=wC;
  const rock=ctx.createLinearGradient(0,50,0,HORIZON_Y);rock.addColorStop(0,'#5f8f93');rock.addColorStop(1,'#3d6f78');ctx.fillStyle=rock;
  ctx.beginPath();ctx.moveTo(330,HORIZON_Y);ctx.lineTo(350,92);ctx.lineTo(392,62);ctx.lineTo(450,52);ctx.lineTo(540,48);ctx.lineTo(610,64);ctx.lineTo(650,96);ctx.lineTo(670,HORIZON_Y);ctx.closePath();ctx.fill();
  ctx.fillStyle='rgba(255,255,255,.12)';ctx.beginPath();ctx.moveTo(392,62);ctx.lineTo(450,52);ctx.lineTo(430,HORIZON_Y);ctx.lineTo(372,HORIZON_Y);ctx.closePath();ctx.fill();
  for(let i=0;i<5;i++){const x=432+i*34,flow=(t*.06+i*23)%60;const fg=ctx.createLinearGradient(0,54,0,HORIZON_Y);fg.addColorStop(0,'rgba(240,255,255,.8)');fg.addColorStop(1,'rgba(205,247,252,.55)');ctx.strokeStyle=fg;ctx.lineWidth=11;ctx.beginPath();ctx.moveTo(x,56);ctx.lineTo(x+(i-2)*2,HORIZON_Y);ctx.stroke();ctx.strokeStyle='rgba(255,255,255,.55)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x-2,56+flow);ctx.lineTo(x-2+(i-2),64+flow+18);ctx.stroke();}
  ctx.restore();}
 // ---- Far hills, bank and trees ----
 ctx.fillStyle=col('far',.5);
 ctx.beginPath();ctx.moveTo(0,145);ctx.bezierCurveTo(72,105,154,94,248,143);ctx.bezierCurveTo(320,111,390,108,468,145);ctx.lineTo(0,145);ctx.closePath();ctx.fill();
 ctx.beginPath();ctx.moveTo(532,145);ctx.bezierCurveTo(622,105,700,103,780,143);ctx.bezierCurveTo(855,91,944,98,1000,137);ctx.lineTo(1000,145);ctx.closePath();ctx.fill();
 const bank=ctx.createLinearGradient(0,95,0,HORIZON_Y);bank.addColorStop(0,rgba(mixRgb(mixRgb(A.far,B.far,k),'#ffffff',.16)));bank.addColorStop(1,col('near'));
 ctx.fillStyle=bank;ctx.beginPath();ctx.moveTo(0,116);ctx.bezierCurveTo(160,95,245,130,365,112);ctx.bezierCurveTo(520,88,665,126,790,108);ctx.bezierCurveTo(880,94,940,105,GAME_WIDTH,112);ctx.lineTo(GAME_WIDTH,HORIZON_Y);ctx.lineTo(0,HORIZON_Y);ctx.closePath();ctx.fill();
 const canopy=col('tree'),trunk=col('trunk');
 [[44,128,.95],[118,124,.72],[205,130,1.05],[300,126,.7],[690,126,.75],[772,130,1],[858,125,.78],[935,129,1.05]].forEach(([x,b,s],i)=>{if(wC>.5&&x>330&&x<670)return;drawTree(x,b,s,canopy,trunk,Math.sin(t*.0012+i)*1.2+wind*.6);});
 ctx.fillStyle=col('tree',.55);for(let i=0;i<18;i++){const x=i*61+12;ctx.beginPath();ctx.arc(x,118+(i%3)*5+Math.sin(t*.001+i)*.6,17+(i%2)*5,Math.PI,0);ctx.fill();}
 // Warm sunbeams for the bright routes.
 const rayA=.1*(wR+wC*.9+wD*.5);
 if(rayA>.005){ctx.save();for(let i=0;i<4;i++){const sx=830,sy=sunY,bx=560-i*120+Math.sin(t*.0004+i)*20;const rg=ctx.createLinearGradient(sx,sy,bx,330);rg.addColorStop(0,`rgba(255,248,210,${rayA})`);rg.addColorStop(1,'rgba(255,248,210,0)');ctx.fillStyle=rg;ctx.beginPath();ctx.moveTo(sx-6,sy);ctx.lineTo(sx+6,sy);ctx.lineTo(bx+46,330);ctx.lineTo(bx-46,330);ctx.closePath();ctx.fill();}ctx.restore();}
 // ---- Water ----
 const water=ctx.createLinearGradient(0,HORIZON_Y,0,GAME_HEIGHT);water.addColorStop(0,rgba(mixRgb(cur.water,nxt.water,k)));water.addColorStop(1,col('deep'));
 ctx.fillStyle=water;ctx.fillRect(0,HORIZON_Y,GAME_WIDTH,GAME_HEIGHT-HORIZON_Y);
 const refl=ctx.createLinearGradient(0,HORIZON_Y,0,HORIZON_Y+75);refl.addColorStop(0,col('sky1',.34));refl.addColorStop(1,col('sky1',0));ctx.fillStyle=refl;ctx.fillRect(0,HORIZON_Y,GAME_WIDTH,75);
 ctx.fillStyle='rgba(133,190,132,.52)';
 ctx.beginPath();ctx.moveTo(0,HORIZON_Y);ctx.lineTo(90,HORIZON_Y);ctx.bezierCurveTo(60,280,34,430,0,GAME_HEIGHT);ctx.closePath();ctx.fill();
 ctx.beginPath();ctx.moveTo(GAME_WIDTH,HORIZON_Y);ctx.lineTo(GAME_WIDTH-90,HORIZON_Y);ctx.bezierCurveTo(GAME_WIDTH-60,280,GAME_WIDTH-34,430,GAME_WIDTH,GAME_HEIGHT);ctx.closePath();ctx.fill();
 ctx.strokeStyle='rgba(240,255,250,.34)';ctx.lineWidth=3;
 ctx.beginPath();ctx.moveTo(90,HORIZON_Y);ctx.bezierCurveTo(60,280,34,430,0,GAME_HEIGHT);ctx.moveTo(GAME_WIDTH-90,HORIZON_Y);ctx.bezierCurveTo(GAME_WIDTH-60,280,GAME_WIDTH-34,430,GAME_WIDTH,GAME_HEIGHT);ctx.stroke();
 // Sun / moon reflection column.
 const glintA=(.5*wR+.85*wD+.55*wN+.4*wC+.22*wS);
 const glintCol=wN>.5?'225,238,255':'255,236,170';
 for(let i=0;i<10;i++){const y=HORIZON_Y+10+i*19,w=18+i*7+Math.sin(t*.003+i)*5;ctx.fillStyle=`rgba(${glintCol},${(glintA*(.5-i*.04)).toFixed(3)})`;ctx.beginPath();ctx.ellipse(830+Math.sin(t*.0018+i*1.2)*6,y,w,2.2+i*.12,0,0,Math.PI*2);ctx.fill();}
 // Waterfall mist and rainbow for the crystal route.
 if(wC>.01){ctx.save();ctx.globalAlpha=wC;
  const fall=ctx.createRadialGradient(500,HORIZON_Y+40,10,500,HORIZON_Y+60,150);fall.addColorStop(0,'rgba(235,255,255,.34)');fall.addColorStop(.6,'rgba(210,250,255,.14)');fall.addColorStop(1,'rgba(210,250,255,0)');ctx.fillStyle=fall;ctx.fillRect(330,HORIZON_Y-10,340,230);
  ctx.strokeStyle='rgba(231,255,255,.5)';ctx.lineWidth=9;for(let x=425;x<=575;x+=30){ctx.beginPath();ctx.moveTo(x,HORIZON_Y);ctx.bezierCurveTo(x-12,210,x+12,270,x,315);ctx.stroke();}
  for(let i=0;i<4;i++){const m=ctx.createRadialGradient(500+(i-1.5)*55,318,4,500+(i-1.5)*55,318,70);m.addColorStop(0,`rgba(240,255,255,${.28+Math.sin(t*.002+i)*.05})`);m.addColorStop(1,'rgba(240,255,255,0)');ctx.fillStyle=m;ctx.fillRect(500+(i-1.5)*55-70,248,140,140);}
  ctx.fillStyle='rgba(230,255,255,.25)';ctx.beginPath();ctx.ellipse(500,315,115,18,0,0,Math.PI*2);ctx.fill();
  ['255,120,120','255,200,110','255,255,150','140,230,160','130,190,255'].forEach((c,i)=>{ctx.strokeStyle=`rgba(${c},.12)`;ctx.lineWidth=5;ctx.beginPath();ctx.arc(560,330,150-i*5,Math.PI*1.12,Math.PI*1.88);ctx.stroke();});
  ctx.restore();}
 // Swamp: reed stems, duckweed and drifting mist.
 if(wS>.01){ctx.save();ctx.globalAlpha=wS;
  ctx.strokeStyle='rgba(55,112,73,.78)';ctx.lineWidth=4;for(let x=24;x<GAME_WIDTH;x+=92){ctx.beginPath();ctx.moveTo(x,HORIZON_Y+3);ctx.lineTo(x-5+wind*2,104);ctx.stroke();}
  ctx.fillStyle='rgba(136,183,103,.85)';for(let i=0;i<13;i++){ctx.beginPath();ctx.arc((i*81+33)%GAME_WIDTH,190+(i*59)%280+Math.sin(t*.0014+i)*1.5,8,0,Math.PI*2);ctx.fill();}
  ctx.restore();}
 const mistA=.14*wS+.12*wN+.04*wC;
 if(mistA>.004){for(let i=0;i<3;i++){const mx=((t*.012*(1+i*.4)+i*380)%1500)-250,my=165+i*52;const mg=ctx.createRadialGradient(mx,my,10,mx,my,260);mg.addColorStop(0,`rgba(236,246,240,${mistA})`);mg.addColorStop(1,'rgba(236,246,240,0)');ctx.save();ctx.scale(1,.22);ctx.fillStyle=mg;ctx.fillRect(mx-260,(my-260*.22*4.5)/.22,520,520);ctx.restore();}}
 // ---- Banks, reeds, lilies (the original Hero language, now swaying) ----
 ctx.fillStyle=col('far',.34);
 ctx.beginPath();ctx.moveTo(0,116);ctx.bezierCurveTo(105,77,205,95,300,116);ctx.lineTo(300,HORIZON_Y);ctx.lineTo(0,HORIZON_Y);ctx.closePath();ctx.fill();
 ctx.beginPath();ctx.moveTo(1000,112);ctx.bezierCurveTo(900,74,820,94,735,113);ctx.lineTo(735,HORIZON_Y);ctx.lineTo(1000,HORIZON_Y);ctx.closePath();ctx.fill();
 const drawReeds=(x,base,flip=1,scale=1)=>{
   ctx.save();ctx.translate(x,base);ctx.rotate(wind*.045*flip);ctx.scale(flip*scale,scale);ctx.strokeStyle='rgba(53,133,87,.9)';ctx.lineWidth=4;ctx.lineCap='round';
   for(let i=0;i<4;i++){const dx=(i-1.5)*8;ctx.beginPath();ctx.moveTo(dx,0);ctx.quadraticCurveTo(dx-8,-20,dx-4,-43-i%2*7);ctx.stroke();ctx.fillStyle='#9b7650';ctx.beginPath();ctx.ellipse(dx-4,-45-i%2*7,3.8,9,-.12,0,Math.PI*2);ctx.fill();ctx.fillStyle='rgba(255,230,190,.3)';ctx.beginPath();ctx.ellipse(dx-5,-47-i%2*7,1.2,5,-.12,0,Math.PI*2);ctx.fill();}
   ctx.restore();
 };
 drawReeds(35,HORIZON_Y+10,1);drawReeds(965,HORIZON_Y+10,-1);drawReeds(78,HORIZON_Y+16,1,.7);drawReeds(924,HORIZON_Y+16,-1,.7);
 const drawLily=(x,y,scale=1,ph=0)=>{
   ctx.save();ctx.translate(x,y+Math.sin(t*.0017+ph)*1.4);ctx.scale(scale,scale);
   ctx.fillStyle='rgba(8,70,70,.2)';ctx.beginPath();ctx.ellipse(0,5,23,7,0,0,Math.PI*2);ctx.fill();
   ctx.fillStyle='#45a96f';ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,19,.28,Math.PI*2-.28);ctx.closePath();ctx.fill();
   ctx.strokeStyle='rgba(20,100,60,.45)';ctx.lineWidth=1.2;for(let i=0;i<5;i++){const a=.6+i*1.1;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(Math.cos(a)*15,Math.sin(a)*15);ctx.stroke();}
   ctx.fillStyle='#ffb3c2';ctx.beginPath();for(let i=0;i<5;i++){const a=i*Math.PI*2/5;ctx.moveTo(2,-3);ctx.ellipse(2+Math.cos(a)*4,-3+Math.sin(a)*4,4,2.4,a,0,Math.PI*2);}ctx.fill();
   ctx.fillStyle='#ffd45a';ctx.beginPath();ctx.arc(2,-3,2.4,0,Math.PI*2);ctx.fill();ctx.restore();
 };
 drawLily(92,245,.8,0);drawLily(910,365,.72,1.7);drawLily(152,330,.55,3.1);drawLily(850,250,.5,4.2);drawLily(62,430,.66,2.4);
 // Stones at the waterline with soft ripples.
 [[26,330,15],[14,410,21],[990,298,14],[978,452,23],[24,520,19]].forEach(([x,y,r],i)=>{ctx.fillStyle='rgba(8,64,80,.22)';ctx.beginPath();ctx.ellipse(x+3,y+r*.55,r*1.2,r*.35,0,0,Math.PI*2);ctx.fill();const sg=ctx.createLinearGradient(x-r,y-r,x+r,y+r);sg.addColorStop(0,'#c6c9bd');sg.addColorStop(1,'#7e8a86');ctx.fillStyle=sg;ctx.beginPath();ctx.ellipse(x,y,r,r*.68,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='rgba(255,255,255,.3)';ctx.beginPath();ctx.ellipse(x-r*.25,y-r*.25,r*.4,r*.18,-.3,0,Math.PI*2);ctx.fill();ctx.strokeStyle=`rgba(236,255,250,${.35+Math.sin(t*.003+i)*.12})`;ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(x,y+r*.35,r*1.4+Math.sin(t*.002+i)*2,r*.45,0,0,Math.PI*2);ctx.stroke();});
 ctx.fillStyle=current_accent_strip(cur,k);ctx.globalAlpha=.23;ctx.fillRect(0,0,GAME_WIDTH,12);ctx.globalAlpha=1;
 // Curved current lines narrow toward the horizon and open up in the foreground.
 for(let row=0;row<10;row++){
  const y=178+row*39,depth=perspectiveT(y),span=62+depth*760,phase=t*.00022+row*.7;
  ctx.strokeStyle='rgba(226,255,249,'+(.09+depth*.12)+')';ctx.lineWidth=1.5+depth*1.2;ctx.beginPath();
  ctx.moveTo(500-span*.5,y+Math.sin(phase)*4);ctx.bezierCurveTo(500-span*.22,y-9+Math.sin(phase+1)*5,500+span*.22,y+9+Math.sin(phase+2)*5,500+span*.5,y+Math.sin(phase+3)*4);ctx.stroke();
  ctx.strokeStyle='rgba(10,91,119,'+(.035+depth*.045)+')';ctx.lineWidth=5+depth*8;ctx.beginPath();ctx.moveTo(500-span*.42,y+12);ctx.quadraticCurveTo(500,y+18+depth*5,500+span*.42,y+12);ctx.stroke();
 }
 const bankPlant=(x,y,flip=1,scale=1)=>{
  ctx.save();ctx.translate(x,y);ctx.rotate(wind*.05*flip);ctx.scale(flip*scale,scale);ctx.strokeStyle='#3d9067';ctx.lineWidth=4;ctx.lineCap='round';
  for(let i=0;i<4;i++){const dx=(i-1.5)*7;ctx.beginPath();ctx.moveTo(dx,0);ctx.quadraticCurveTo(dx-8,-18,dx-4,-39-i%2*8);ctx.stroke();ctx.fillStyle='#a67b4c';ctx.beginPath();ctx.ellipse(dx-4,-42-i%2*8,3.5,8,-.15,0,Math.PI*2);ctx.fill();}
  ctx.restore();
 };
 bankPlant(28,245,1,.8);bankPlant(972,280,-1,.88);bankPlant(18,470,1,1.05);bankPlant(982,505,-1,1.1);
 // Depth wash, sparkles and a soft foreground shelf.
 const depthWash=ctx.createLinearGradient(0,150,0,GAME_HEIGHT);depthWash.addColorStop(0,'rgba(225,255,244,.08)');depthWash.addColorStop(.52,'rgba(18,112,139,.025)');depthWash.addColorStop(1,'rgba(7,55,83,.24)');ctx.fillStyle=depthWash;ctx.fillRect(0,HORIZON_Y,GAME_WIDTH,GAME_HEIGHT-HORIZON_Y);
 for(let i=0;i<7;i++){const y=220+i*49,spread=95+i*42,phase=t*.00035+i*.9;ctx.strokeStyle=`rgba(238,255,249,${.12-i*.009})`;ctx.lineWidth=1.4+i*.22;ctx.beginPath();ctx.moveTo(500-spread,y+Math.sin(phase)*4);ctx.bezierCurveTo(500-spread*.45,y-7,500+spread*.45,y+7,500+spread,y+Math.cos(phase)*4);ctx.stroke();}
 for(let i=0;i<22;i++){const x=70+(i*137)%860,y=HORIZON_Y+25+(i*83)%380,tw=Math.max(0,Math.sin(t*.003+i*1.9)),sz=2+perspectiveT(y)*4*tw;if(tw<.15)continue;ctx.strokeStyle=`rgba(255,255,245,${.5*tw*(1-wN*.4)})`;ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(x-sz,y);ctx.lineTo(x+sz,y);ctx.moveTo(x,y-sz*.7);ctx.lineTo(x,y+sz*.7);ctx.stroke();}
 ctx.fillStyle='rgba(241,255,247,.16)';ctx.beginPath();ctx.ellipse(500,545,420,34,0,0,Math.PI*2);ctx.fill();
 ctx.fillStyle='rgba(7,57,78,.10)';ctx.beginPath();ctx.moveTo(0,530);ctx.quadraticCurveTo(220,498,420,535);ctx.quadraticCurveTo(710,575,1000,520);ctx.lineTo(1000,560);ctx.lineTo(0,560);ctx.closePath();ctx.fill();
 // Fireflies for the swamp and the lunar lagoon.
 const flyA=Math.min(1,wS*.8+wN);
 if(flyA>.02){for(let i=0;i<16;i++){const x=((i*113+Math.sin(t*.0004+i)*34)+GAME_WIDTH)%GAME_WIDTH,y=165+(i*47)%300+Math.cos(t*.0006+i*1.7)*14,p=.35+.65*Math.pow(Math.sin(t*.003+i*2.1)*.5+.5,2);const fg=ctx.createRadialGradient(x,y,0,x,y,10);fg.addColorStop(0,`rgba(255,248,170,${.55*p*flyA})`);fg.addColorStop(1,'rgba(255,248,170,0)');ctx.fillStyle=fg;ctx.fillRect(x-10,y-10,20,20);ctx.fillStyle=`rgba(255,255,220,${.95*p*flyA})`;ctx.beginPath();ctx.arc(x,y,1.7,0,Math.PI*2);ctx.fill();}}
 // Night tint and a gentle vignette keep the eye on the lanes.
 if(wN>.01){ctx.fillStyle=`rgba(8,20,60,${(.2*wN).toFixed(3)})`;ctx.fillRect(0,0,GAME_WIDTH,GAME_HEIGHT);}
 const vg=ctx.createRadialGradient(500,300,260,500,300,640);vg.addColorStop(0,'rgba(0,20,40,0)');vg.addColorStop(1,`rgba(0,20,40,${(.16+.12*wN).toFixed(3)})`);ctx.fillStyle=vg;ctx.fillRect(0,0,GAME_WIDTH,GAME_HEIGHT);
}
function current_accent_strip(cur,k){const nxt=routes[(routes.indexOf(cur)+1)%routes.length];return rgba(mixRgb(cur.accent,nxt.accent,k));}
// Shows the chosen scenery (and Pipa) behind the "ready" dialog, before the match starts.
function previewScene(){const saved=elapsed;elapsed=0;drawRiver(performance.now());drawDuck(laneX(2,PLAYER_Y),PLAYER_Y,1.12,HERO_MOTHER);elapsed=saved;}
function updateHud(){const current=level(),duration=modeDuration();$('.score b').textContent=Math.floor(score);$('.rescue b').textContent=rescued;$('.rescue-goal').textContent=gameMode==='rescate'?' · ∞':gameMode==='coleccion'?' / 10':'';$('.timer b').textContent=duration?`${Math.max(0,Math.ceil((duration-elapsed)/1000))}s`:`${Math.floor(elapsed/60e3)}:${String(Math.floor(elapsed/1000)%60).padStart(2,'0')}`;$('.combo b').textContent=`x${combo}`;$('.level-name').textContent=gameMode==='oleadas'?`Oleada ${Math.min(5,Math.floor(elapsed/45000)+1)} / 5`:`Nivel ${levelNumber()}: ${current.name}`;$('.game-progress span').style.width=`${duration?Math.min(100,elapsed/duration*100):Math.min(100,(elapsed%45000)/450)}%`;}
function frame(t){
 if(!running)return;
 if(paused){last=t;requestAnimationFrame(frame);return;}
 const delta=Math.min(32,t-last||16);last=t;elapsed+=delta;
 const stage=Math.floor(elapsed/45000);speed=Math.min(difficultyConfig.maxSpeed,difficultyConfig.baseSpeed+stage*difficultyConfig.step);
 drawRiver(t);
 const targetX=laneX(lane,PLAYER_Y);drawDuck(targetX,PLAYER_Y,1.12,HERO_MOTHER);
 if(shield){ctx.strokeStyle='#e2ffff';ctx.lineWidth=5;ctx.beginPath();ctx.arc(targetX,PLAYER_Y-12,48,0,7);ctx.stroke();}
 objects.forEach(o=>{
   o.y+=speed*delta/16;
   o.x=laneX(o.laneIndex,o.y);
   o.scale=depthScale(o.y);
   object(o);
   if(o.laneIndex===lane&&Math.abs(o.y-PLAYER_Y)<27){collect(o);o.used=true;}
 });
 objects=objects.filter(o=>o.y<GAME_HEIGHT+65&&!o.used);
 spawnTimer+=delta;while(spawnTimer>=difficultyConfig.spawnEvery){spawnTimer-=difficultyConfig.spawnEvery;addObject();}
 score+=.12*speed;updateHud();
 const duration=modeDuration();
 if(gameMode==='coleccion'&&rescued>=10)endGame(true);
 else if(duration&&elapsed>=duration)endGame(lives>0);
 else if(running)requestAnimationFrame(frame);
}
function getScores(){try{const scores=JSON.parse(localStorage.getItem('pato-rescate-scores')||'[]');return Array.isArray(scores)?scores.map(item=>typeof item==='number'?{name:'Pipa',score:item,rescued:0}:item).filter(item=>Number.isFinite(item.score)):[]}catch{return []}}function getStats(){try{return JSON.parse(localStorage.getItem('pato-rescate-stats')||'{"games":0,"ducks":0}')}catch{return {games:0,ducks:0}}}function saveScore(){const entry={name:playerName,score:Math.floor(score),rescued};const scores=[...getScores(),entry].sort((a,b)=>b.score-a.score).slice(0,5);const stats=getStats();stats.games=(stats.games||0)+1;stats.ducks=(stats.ducks||0)+rescued;localStorage.setItem('pato-rescate-scores',JSON.stringify(scores));localStorage.setItem('pato-rescate-stats',JSON.stringify(stats));renderScores(scores)}function renderScores(scores=getScores()){const stats=getStats(),list=$('#rank-list');$('#stat-games').textContent=stats.games||0;$('#stat-ducks').textContent=stats.ducks||0;$('#stat-best').textContent=(scores[0]?.score||0).toLocaleString('es-AR');list.replaceChildren();const defaults=[{name:'Juli',score:7480,rescued:0},{name:'Milo',score:6920,rescued:0}];[0,1].forEach(index=>{const entry=scores[index+3]||defaults[index],p=document.createElement('p'),rank=document.createElement('b'),name=document.createTextNode(`${entry.name}${entry.rescued?` · ${entry.rescued} 🦆`:''}`),points=document.createElement('span');rank.textContent=String(index+4);points.textContent=Number(entry.score||0).toLocaleString('es-AR');p.append(rank,name,points);list.append(p);});}
function showResult(win){const result=$('#result');const titles={rescate:win?'¡Travesía completada!':'A remar una vez más',contrarreloj:win?'¡Se acabó el tiempo!':'A remar una vez más',coleccion:win?'¡Colección completa!':'A remar una vez más',supervivencia:win?'¡Sobreviviste al río!':'A remar una vez más',oleadas:win?'¡Cinco oleadas superadas!':'A remar una vez más'};$('#result-title').textContent=titles[gameMode]||(win?'¡Aventura completada!':'A remar una vez más');const detail=gameMode==='contrarreloj'?`En 60 segundos rescataste ${rescued} patitos`:gameMode==='coleccion'?`Rescataste ${rescued} de 10 patitos`:gameMode==='supervivencia'?`Resististe ${Math.floor(elapsed/1000)} segundos con una sola vida`:gameMode==='oleadas'?`Llegaste a la oleada ${Math.min(5,Math.floor(elapsed/45000)+1)} de 5 y rescataste ${rescued} patitos`:`Navegaste ${Math.floor(elapsed/60000)} minuto${elapsed>=120000?'s':''} y rescataste ${rescued} patitos` ;$('#result-message').textContent=`${detail} y sumaste ${Math.floor(score)} puntos.`;result.classList.add('show');result.setAttribute('aria-hidden','false');result.querySelector('.result-action').focus()}function endGame(win=false){if(finished)return;finished=true;running=false;sounds.stopMusic();sounds.effect('finish');saveScore();setTimeout(()=>showResult(win),120)}function stopGame(){running=false;paused=false;sounds.stopMusic();$('#game .pause-overlay').hidden=true;}function togglePause(){if(!running)return;paused=!paused;const overlay=$('#game .pause-overlay');overlay.hidden=!paused;$('.pause-game').textContent=paused?'▶':'Ⅱ';$('.pause-game').setAttribute('aria-label',paused?'Reanudar partida':'Pausar partida');sounds.sync();sounds.effect(paused?'tap':'level');}
const readyModal=$('#ready-modal');
function prepareGame(e){
  e.preventDefault();
  playerName=$('#player-name').value.trim().replace(/\s+/g,' ').slice(0,14)||'Pipa';
  $('#player-name').value=playerName;
  const difficulty=document.querySelector('input[name="difficulty"]:checked').value;
  gameMode=document.querySelector('input[name="mode"]:checked').value;
  routeStart=Number(document.querySelector('input[name="scene"]:checked').value);
  difficultyConfig=difficulties[difficulty];
  const modeDescriptions={
    rescate:'Recorré el río y rescatá tantos patitos como puedas durante la travesía.',
    contrarreloj:'Tenés 60 segundos para rescatar la mayor cantidad de patitos y sumar puntos.',
    coleccion:'Tu objetivo es rescatar 10 patitos antes de completar la partida.',
    supervivencia:'Sobreviví durante 120 segundos con una sola vida. Evitá los obstáculos.',
    oleadas:'Superá cinco oleadas de obstáculos y mantené a la pato-patrulla a salvo.'
  };
  const sceneLabel=document.querySelector('input[name="scene"]:checked').nextElementSibling.textContent.trim();
  const difficultyLabel=document.querySelector('input[name="difficulty"]:checked').nextElementSibling.textContent.trim();
  $('#ready-title').textContent=`${playerName}, ¡a jugar!`;
  $('#ready-mode-description').textContent=`${modeDescriptions[gameMode]} Escenario: ${sceneLabel}. Dificultad: ${difficultyLabel}.`;
  closeModal($('#setup'));
  previewScene();
  readyModal.showModal();
}
function startGame(){
  speed=difficultyConfig.baseSpeed;
  lane=2;score=0;rescued=0;lives=gameMode==='supervivencia'?1:3;objects=[];spawnTimer=0;last=0;elapsed=0;shield=0;combo=1;lastRescueAt=-18000;nextDuckAt=9000+Math.random()*4000;finished=false;paused=false;
  $('.pause-game').textContent='Ⅱ';
  sounds.wake();sounds.effect('level');updateHud();running=true;
  setGameView(true);sounds.sync();requestAnimationFrame(frame);
}
$('#game-form').addEventListener('submit',prepareGame);
$('#start-game').addEventListener('click',()=>{readyModal.close();startGame();});
readyModal.addEventListener('cancel',e=>{e.preventDefault();readyModal.close();modal('setup');});$('.pause-game').addEventListener('click',togglePause);$('#restart-game').addEventListener('click',startGame);$('#game .pause-overlay').addEventListener('click',togglePause);window.addEventListener('keydown',e=>{if(e.key==='Escape'){const open=$('.modal.show');if(open)closePageModal(open);return}if(!running)return;if(e.key.toLowerCase()==='p'&&!e.repeat){e.preventDefault();togglePause();}if(!paused&&e.key==='ArrowLeft'){lane=Math.max(0,lane-1);sounds.effect('move');}if(!paused&&e.key==='ArrowRight'){lane=Math.min(4,lane+1);sounds.effect('move');}});$('#result .result-action').addEventListener('click',()=>closeModal($('#result')));renderScores();

$('#music-enabled').addEventListener('change',e=>{soundSettings.music=e.target.checked;sounds.wake();syncSoundControls();sounds.effect('tap');});$('#effects-enabled').addEventListener('change',e=>{soundSettings.effects=e.target.checked;sounds.wake();syncSoundControls();sounds.effect('tap');});['music','effects'].forEach(name=>{const input=$(`#${name}-volume`);input.addEventListener('input',()=>{soundSettings[`${name}Volume`]=Number(input.value);syncSoundControls();});});$('.sound-preview').addEventListener('click',()=>{sounds.wake();sounds.effect('rescue');});document.querySelectorAll('button, [data-modal]').forEach(button=>button.addEventListener('click',()=>{if(!button.closest('#sound'))sounds.effect('tap');}));syncSoundControls();
previewScene();
