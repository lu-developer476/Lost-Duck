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
 {id:'rio',name:'Río alegre',water:'#46bcd0',wave:'rgba(255,255,255,.2)',duck:'#fff1c8',enemy:['log','fish','boat'],accent:'#70c487'},
 {id:'atardecer',name:'Cañón dorado',water:'#b76d65',wave:'rgba(255,221,157,.3)',duck:'#fff0c3',enemy:['log','crab','heron'],accent:'#e4a05c'},
 {id:'pantano',name:'Pantano de juncos',water:'#367c73',wave:'rgba(196,239,192,.18)',duck:'#fff5ca',enemy:['lily','otter','net'],accent:'#749954'},
 {id:'noche',name:'Laguna lunar',water:'#174f79',wave:'rgba(183,230,243,.22)',duck:'#fff9d8',enemy:['whirlpool','fish','heron'],accent:'#595a96'},
 {id:'cascada',name:'Cascada cristalina',water:'#299eb2',wave:'rgba(220,255,255,.36)',duck:'#fffbe6',enemy:['fish','heron','otter'],accent:'#9be8e5'}
];
function level(){return routes[(routeStart+Math.floor(elapsed/45000))%routes.length]}
function levelNumber(){return Math.floor(elapsed/45000)+1}
function drawDuck(x,y,s=1,feather='#fff3d8'){
ctx.save();ctx.translate(x,y);ctx.scale(s,s);
const body=ctx.createLinearGradient(-34,-34,38,26);body.addColorStop(0,'#fffef6');body.addColorStop(.48,feather);body.addColorStop(1,'#d9c79f');
const wing=ctx.createLinearGradient(-17,-18,24,20);wing.addColorStop(0,'#fff5d8');wing.addColorStop(.6,'#f1d99d');wing.addColorStop(1,'#d4b675');
ctx.fillStyle='rgba(12,75,94,.2)';ctx.beginPath();ctx.ellipse(2,25,53,10,0,0,Math.PI*2);ctx.fill();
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
// Feather grooves and soft rim lighting give the Hero duck a more dimensional finish.
ctx.strokeStyle='rgba(164,126,72,.28)';ctx.lineWidth=1.35;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-27,-2);ctx.quadraticCurveTo(-13,-10,2,-5);ctx.moveTo(-24,5);ctx.quadraticCurveTo(-10,-1,4,5);ctx.moveTo(-19,11);ctx.quadraticCurveTo(-7,5,5,11);ctx.stroke();
ctx.strokeStyle='rgba(255,255,255,.68)';ctx.lineWidth=2;ctx.beginPath();ctx.arc(-5,-1,36,3.7,5.45);ctx.stroke();
ctx.fillStyle='rgba(255,255,255,.24)';ctx.beginPath();ctx.ellipse(9,-53,8,3,-.5,0,Math.PI*2);ctx.fill();
ctx.restore();
}
function object(o){
  ctx.save();ctx.translate(o.x,o.y);ctx.scale(o.scale||1,o.scale||1);
  if(o.type==='baby'){drawDuck(0,-2,.55,'#fff0c8');}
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
  }else if(o.type==='fish'){
    const g=ctx.createLinearGradient(0,-16,0,16);g.addColorStop(0,'#ffb17f');g.addColorStop(.5,'#f27c65');g.addColorStop(1,'#c85655');ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(-13,0);ctx.lineTo(-33,-15);ctx.quadraticCurveTo(-27,0,-33,15);ctx.lineTo(-13,5);ctx.ellipse(4,0,22,14,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='rgba(255,235,204,.58)';ctx.beginPath();ctx.ellipse(0,6,12,5,-.1,0,Math.PI*2);ctx.fill();ctx.strokeStyle='rgba(170,69,68,.42)';ctx.lineWidth=1.4;for(let x=-7;x<=9;x+=7){ctx.beginPath();ctx.arc(x,0,8,-.8,.8);ctx.stroke();}ctx.fillStyle='#23394c';ctx.beginPath();ctx.arc(17,-4,2.5,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(18,-5,1,0,Math.PI*2);ctx.fill();
  }else if(o.type==='boat'){
    ctx.fillStyle='rgba(11,70,92,.18)';ctx.beginPath();ctx.ellipse(0,18,39,7,0,0,Math.PI*2);ctx.fill();const hull=ctx.createLinearGradient(0,0,0,27);hull.addColorStop(0,'#ff9a72');hull.addColorStop(1,'#b64f4e');ctx.fillStyle=hull;ctx.beginPath();ctx.moveTo(-38,-4);ctx.lineTo(36,-4);ctx.lineTo(24,19);ctx.quadraticCurveTo(0,27,-24,19);ctx.closePath();ctx.fill();
    ctx.fillStyle='#fff3d7';ctx.beginPath();ctx.moveTo(-20,-22);ctx.lineTo(20,-22);ctx.lineTo(20,-2);ctx.lineTo(-20,-2);ctx.closePath();ctx.fill();ctx.fillStyle='#9ed3cb';ctx.fillRect(-12,-17,11,10);ctx.fillRect(3,-17,11,10);ctx.fillStyle='#d87554';ctx.fillRect(-25,-27,50,6);ctx.strokeStyle='#704a37';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(0,-27);ctx.lineTo(0,-42);ctx.stroke();ctx.fillStyle='#ffe4a7';ctx.beginPath();ctx.moveTo(1,-41);ctx.lineTo(19,-34);ctx.lineTo(1,-28);ctx.closePath();ctx.fill();
  }else if(o.type==='crab'){
    ctx.strokeStyle='#b74b45';ctx.lineWidth=5;ctx.lineCap='round';for(let side of [-1,1]){for(let i=0;i<3;i++){const x=side*(8+i*5);ctx.beginPath();ctx.moveTo(x,7);ctx.lineTo(x+side*(10+i*3),17);ctx.stroke();}ctx.beginPath();ctx.moveTo(side*13,-4);ctx.quadraticCurveTo(side*26,-17,side*30,-23);ctx.stroke();ctx.fillStyle='#f47a61';ctx.beginPath();ctx.arc(side*31,-25,7,0,Math.PI*2);ctx.fill();}
    const shell=ctx.createLinearGradient(-15,-17,12,18);shell.addColorStop(0,'#ffad76');shell.addColorStop(.55,'#ee6a57');shell.addColorStop(1,'#b94c4b');ctx.fillStyle=shell;ctx.beginPath();ctx.ellipse(0,3,21,15,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(-7,-12,4,0,Math.PI*2);ctx.arc(7,-12,4,0,Math.PI*2);ctx.fill();ctx.fillStyle='#283745';ctx.beginPath();ctx.arc(-7,-12,1.8,0,Math.PI*2);ctx.arc(7,-12,1.8,0,Math.PI*2);ctx.fill();
  }else if(o.type==='heron'){
    ctx.fillStyle='rgba(18,71,85,.14)';ctx.beginPath();ctx.ellipse(-9,20,21,5,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#f2eee5';ctx.beginPath();ctx.ellipse(-13,2,19,12,-.3,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#e4e8e0';ctx.lineWidth=8;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-5,13);ctx.quadraticCurveTo(-16,-2,-4,-14);ctx.quadraticCurveTo(3,-22,9,-24);ctx.stroke();ctx.fillStyle='#596e78';ctx.beginPath();ctx.ellipse(7,-24,8,9,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#f2aa45';ctx.beginPath();ctx.moveTo(13,-25);ctx.lineTo(39,-20);ctx.lineTo(13,-17);ctx.closePath();ctx.fill();ctx.fillStyle='#253342';ctx.beginPath();ctx.arc(9,-27,2,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#bd914e';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-18,13);ctx.lineTo(-20,33);ctx.moveTo(-5,14);ctx.lineTo(-3,32);ctx.stroke();
  }else if(o.type==='otter'){
    const fur=ctx.createLinearGradient(-20,-20,23,18);fur.addColorStop(0,'#b48460');fur.addColorStop(.55,'#80563f');fur.addColorStop(1,'#4e382f');ctx.fillStyle=fur;ctx.beginPath();ctx.ellipse(-2,5,27,16,-.12,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(17,-10,13,0,Math.PI*2);ctx.fill();ctx.fillStyle='#e7c6a1';ctx.beginPath();ctx.ellipse(24,-5,9,6,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#282f35';ctx.beginPath();ctx.arc(26,-9,2.2,0,Math.PI*2);ctx.arc(30,-3,2,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#593d30';ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(-24,7);ctx.quadraticCurveTo(-39,10,-40,1);ctx.stroke();
  }else if(o.type==='net'){
    ctx.shadowColor='rgba(0,0,0,.15)';ctx.shadowBlur=6;ctx.strokeStyle='#e7d7b4';ctx.lineWidth=5;ctx.beginPath();ctx.arc(0,0,25,0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0;ctx.strokeStyle='rgba(119,104,83,.8)';ctx.lineWidth=1.5;for(let i=-16;i<=16;i+=8){ctx.beginPath();ctx.moveTo(i,-19);ctx.lineTo(i,19);ctx.moveTo(-19,i);ctx.lineTo(19,i);ctx.stroke();}
  }else if(o.type==='whirlpool'){
    for(let r=29;r>4;r-=7){ctx.strokeStyle='rgba(210,249,245,'+(.28+(29-r)/45)+')';ctx.lineWidth=5;ctx.beginPath();ctx.arc(0,0,r,.28,Math.PI*1.88);ctx.stroke();}ctx.fillStyle='rgba(17,91,126,.22)';ctx.beginPath();ctx.arc(0,0,7,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}
function addObject(){const current=level(),roll=Math.random();let type;if(elapsed>=nextDuckAt){type='baby';nextDuckAt=elapsed+(gameMode==='coleccion'?5200:9000)+Math.random()*(gameMode==='coleccion'?1800:7000)}else if(roll<.09)type='star';else if(roll<.15)type='shield';else type=current.enemy[Math.floor(Math.random()*current.enemy.length)];const laneIndex=Math.floor(Math.random()*5);objects.push({laneIndex,x:laneX(laneIndex,HORIZON_Y+8),y:HORIZON_Y+8,type,scale:depthScale(HORIZON_Y+8)});}
function collect(o){if(o.type==='baby'){combo=elapsed-lastRescueAt<18000?Math.min(combo+1,5):1;lastRescueAt=elapsed;rescued++;score+=150*combo;sounds.effect('rescue');}else if(o.type==='star'){score+=250*combo;sounds.effect('star');}else if(o.type==='shield'){shield=1;sounds.effect('shield');}else if(shield){shield=0;combo=1;sounds.effect('blocked');}else{lives--;combo=1;sounds.effect('hit');if(!lives)endGame(false);}}
function drawRiver(t){
 const current=level();
 ctx.clearRect(0,0,GAME_WIDTH,GAME_HEIGHT);
 const sky=ctx.createLinearGradient(0,0,0,HORIZON_Y);
 sky.addColorStop(0,'#bceceb');
 sky.addColorStop(1,'#d9efdc');
 ctx.fillStyle=sky;
 ctx.fillRect(0,0,GAME_WIDTH,HORIZON_Y);
 // Hero-style sun, soft clouds and layered green riverbanks.
 ctx.fillStyle='rgba(255,214,91,.96)';
 ctx.beginPath();ctx.arc(830,58,34,0,Math.PI*2);ctx.fill();
 const cloud=(x,y,s=1)=>{
   ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.fillStyle='rgba(255,253,245,.94)';
   ctx.beginPath();ctx.arc(0,8,17,Math.PI,0);ctx.arc(18,0,22,Math.PI,0);ctx.arc(39,8,16,Math.PI,0);ctx.lineTo(55,16);ctx.lineTo(-17,16);ctx.closePath();ctx.fill();ctx.restore();
 };
 cloud(125,55,.9);cloud(610,95,.68);
  // Rounded, layered hills repeat the soft silhouette language of the Hero.
 ctx.fillStyle='rgba(137,198,145,.48)';
 ctx.beginPath();ctx.moveTo(0,145);ctx.bezierCurveTo(72,105,154,94,248,143);ctx.bezierCurveTo(320,111,390,108,468,145);ctx.lineTo(0,145);ctx.closePath();ctx.fill();
 ctx.fillStyle='rgba(105,174,122,.34)';
 ctx.beginPath();ctx.moveTo(532,145);ctx.bezierCurveTo(622,105,700,103,780,143);ctx.bezierCurveTo(855,91,944,98,1000,137);ctx.lineTo(1000,145);ctx.closePath();ctx.fill();
 const bank=ctx.createLinearGradient(0,95,0,HORIZON_Y);
 bank.addColorStop(0,'#a8d59a');bank.addColorStop(1,'#6eae79');
 ctx.fillStyle=bank;ctx.beginPath();ctx.moveTo(0,116);
 ctx.bezierCurveTo(160,95,245,130,365,112);
 ctx.bezierCurveTo(520,88,665,126,790,108);
 ctx.bezierCurveTo(880,94,940,105,GAME_WIDTH,112);
 ctx.lineTo(GAME_WIDTH,HORIZON_Y);ctx.lineTo(0,HORIZON_Y);ctx.closePath();ctx.fill();
 ctx.fillStyle='rgba(66,139,91,.45)';
 for(let i=0;i<18;i++){const x=i*61+12;ctx.beginPath();ctx.arc(x,116+(i%3)*5,17+(i%2)*5,Math.PI,0);ctx.fill();}
 const water=ctx.createLinearGradient(0,HORIZON_Y,0,GAME_HEIGHT);
 water.addColorStop(0,current.water);water.addColorStop(1,'#238eae');
 ctx.fillStyle=water;ctx.fillRect(0,HORIZON_Y,GAME_WIDTH,GAME_HEIGHT-HORIZON_Y);
 // Subtle translucent riverbanks frame the playable water without changing lane geometry.
 ctx.fillStyle='rgba(133,190,132,.52)';
 ctx.beginPath();ctx.moveTo(0,HORIZON_Y);ctx.lineTo(90,HORIZON_Y);ctx.bezierCurveTo(60,280,34,430,0,GAME_HEIGHT);ctx.closePath();ctx.fill();
 ctx.beginPath();ctx.moveTo(GAME_WIDTH,HORIZON_Y);ctx.lineTo(GAME_WIDTH-90,HORIZON_Y);ctx.bezierCurveTo(GAME_WIDTH-60,280,GAME_WIDTH-34,430,GAME_WIDTH,GAME_HEIGHT);ctx.closePath();ctx.fill();
 if(current.id==='atardecer'){
   ctx.fillStyle='rgba(255,213,112,.2)';ctx.beginPath();ctx.ellipse(830,185,95,20,0,0,Math.PI*2);ctx.fill();
 }
 if(current.id==='pantano'){
   ctx.strokeStyle='rgba(55,112,73,.78)';ctx.lineWidth=4;
   for(let x=24;x<GAME_WIDTH;x+=92){ctx.beginPath();ctx.moveTo(x,HORIZON_Y+3);ctx.lineTo(x-5,104);ctx.stroke();}
   ctx.fillStyle='rgba(136,183,103,.85)';
   for(let i=0;i<13;i++){ctx.beginPath();ctx.arc((i*81+33)%GAME_WIDTH,190+(i*59)%280,8,0,Math.PI*2);ctx.fill();}
 }
 if(current.id==='noche'){
   ctx.fillStyle='rgba(255,244,179,.85)';
   for(let i=0;i<24;i++)ctx.fillRect((i*89)%990,(i*61)%125,2,2);
   ctx.fillStyle='rgba(236,246,255,.22)';ctx.beginPath();ctx.arc(830,58,38,0,Math.PI*2);ctx.fill();
 }
 if(current.id==='cascada'){
   const fall=ctx.createLinearGradient(0,HORIZON_Y,0,335);
   fall.addColorStop(0,'rgba(235,255,255,.34)');fall.addColorStop(.62,'rgba(210,250,255,.2)');fall.addColorStop(1,'rgba(210,250,255,0)');
   ctx.fillStyle=fall;ctx.fillRect(410,HORIZON_Y,180,190);
   ctx.strokeStyle='rgba(231,255,255,.5)';ctx.lineWidth=9;
   for(let x=425;x<=575;x+=30){ctx.beginPath();ctx.moveTo(x,HORIZON_Y);ctx.bezierCurveTo(x-12,210,x+12,270,x,315);ctx.stroke();}
   ctx.fillStyle='rgba(230,255,255,.25)';ctx.beginPath();ctx.ellipse(500,315,115,18,0,0,Math.PI*2);ctx.fill();
 }
 // Hero-inspired river details: rounded green hills, reeds and lily pads.
 ctx.fillStyle='rgba(126,190,137,.34)';
 ctx.beginPath();ctx.moveTo(0,116);ctx.bezierCurveTo(105,77,205,95,300,116);ctx.lineTo(300,HORIZON_Y);ctx.lineTo(0,HORIZON_Y);ctx.closePath();ctx.fill();
 ctx.beginPath();ctx.moveTo(1000,112);ctx.bezierCurveTo(900,74,820,94,735,113);ctx.lineTo(735,HORIZON_Y);ctx.lineTo(1000,HORIZON_Y);ctx.closePath();ctx.fill();
 const drawReeds=(x,base,flip=1)=>{
   ctx.save();ctx.translate(x,base);ctx.scale(flip,1);ctx.strokeStyle='rgba(53,133,87,.88)';ctx.lineWidth=4;ctx.lineCap='round';
   for(let i=0;i<3;i++){const dx=(i-1)*9;ctx.beginPath();ctx.moveTo(dx,0);ctx.quadraticCurveTo(dx-8,-20,dx-4,-43-i*5);ctx.stroke();ctx.fillStyle='#9b7650';ctx.beginPath();ctx.ellipse(dx-4,-45-i*5,4,9,-.12,0,Math.PI*2);ctx.fill();}
   ctx.restore();
 };
 drawReeds(35,HORIZON_Y+10,1);drawReeds(965,HORIZON_Y+10,-1);
 const drawLily=(x,y,scale=1)=>{
   ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);ctx.fillStyle='#45a96f';ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,19,.28,Math.PI*2-.28);ctx.closePath();ctx.fill();
   ctx.fillStyle='#ff91a5';ctx.beginPath();ctx.arc(2,-3,5,0,Math.PI*2);ctx.fill();ctx.restore();
 };
 drawLily(92,245,.8);drawLily(910,365,.72);
 // Keep the turquoise river visually uninterrupted; lane movement remains logical.
 ctx.fillStyle=current.accent;ctx.globalAlpha=.23;ctx.fillRect(0,0,GAME_WIDTH,12);ctx.globalAlpha=1;
 // Curved current lines narrow toward the horizon and open up in the foreground.
 for(let row=0;row<10;row++){
  const y=178+row*39,depth=perspectiveT(y),span=62+depth*760,phase=t*.00022+row*.7;
  ctx.strokeStyle='rgba(226,255,249,'+(.09+depth*.12)+')';ctx.lineWidth=1.5+depth*1.2;ctx.beginPath();
  ctx.moveTo(500-span*.5,y+Math.sin(phase)*4);ctx.bezierCurveTo(500-span*.22,y-9+Math.sin(phase+1)*5,500+span*.22,y+9+Math.sin(phase+2)*5,500+span*.5,y+Math.sin(phase+3)*4);ctx.stroke();
  ctx.strokeStyle='rgba(10,91,119,'+(.035+depth*.045)+')';ctx.lineWidth=5+depth*8;ctx.beginPath();ctx.moveTo(500-span*.42,y+12);ctx.quadraticCurveTo(500,y+18+depth*5,500+span*.42,y+12);ctx.stroke();
 }
 const bankPlant=(x,y,flip=1,scale=1)=>{
  ctx.save();ctx.translate(x,y);ctx.scale(flip*scale,scale);ctx.strokeStyle='#3d9067';ctx.lineWidth=4;ctx.lineCap='round';
  for(let i=0;i<4;i++){const dx=(i-1.5)*7;ctx.beginPath();ctx.moveTo(dx,0);ctx.quadraticCurveTo(dx-8,-18,dx-4,-39-i%2*8);ctx.stroke();ctx.fillStyle='#a67b4c';ctx.beginPath();ctx.ellipse(dx-4,-42-i%2*8,3.5,8,-.15,0,Math.PI*2);ctx.fill();}
  ctx.restore();
 };
 bankPlant(28,245,1,.8);bankPlant(972,280,-1,.88);bankPlant(18,470,1,1.05);bankPlant(982,505,-1,1.1);
 // Foreground depth shelf, glints and submerged color bands make the water feel volumetric.
 const depthWash=ctx.createLinearGradient(0,150,0,GAME_HEIGHT);depthWash.addColorStop(0,'rgba(225,255,244,.08)');depthWash.addColorStop(.52,'rgba(18,112,139,.025)');depthWash.addColorStop(1,'rgba(7,55,83,.22)');ctx.fillStyle=depthWash;ctx.fillRect(0,HORIZON_Y,GAME_WIDTH,GAME_HEIGHT-HORIZON_Y);
 for(let i=0;i<7;i++){const y=220+i*49,spread=95+i*42,phase=t*.00035+i*.9;ctx.strokeStyle=`rgba(238,255,249,${.12-i*.009})`;ctx.lineWidth=1.4+i*.22;ctx.beginPath();ctx.moveTo(500-spread,y+Math.sin(phase)*4);ctx.bezierCurveTo(500-spread*.45,y-7,500+spread*.45,y+7,500+spread,y+Math.cos(phase)*4);ctx.stroke();}
 ctx.fillStyle='rgba(241,255,247,.16)';ctx.beginPath();ctx.ellipse(500,545,420,34,0,0,Math.PI*2);ctx.fill();
 ctx.fillStyle='rgba(7,57,78,.10)';ctx.beginPath();ctx.moveTo(0,530);ctx.quadraticCurveTo(220,498,420,535);ctx.quadraticCurveTo(710,575,1000,520);ctx.lineTo(1000,560);ctx.lineTo(0,560);ctx.closePath();ctx.fill();
 ctx.fillStyle=current.accent;ctx.globalAlpha=.23;ctx.fillRect(0,0,GAME_WIDTH,12);ctx.globalAlpha=1;
}
function updateHud(){const current=level(),duration=modeDuration();$('.score b').textContent=Math.floor(score);$('.rescue b').textContent=rescued;$('.rescue-goal').textContent=gameMode==='rescate'?' · ∞':gameMode==='coleccion'?' / 10':'';$('.timer b').textContent=duration?`${Math.max(0,Math.ceil((duration-elapsed)/1000))}s`:`${Math.floor(elapsed/60e3)}:${String(Math.floor(elapsed/1000)%60).padStart(2,'0')}`;$('.combo b').textContent=`x${combo}`;$('.level-name').textContent=gameMode==='oleadas'?`Oleada ${Math.min(5,Math.floor(elapsed/45000)+1)} / 5`:`Nivel ${levelNumber()}: ${current.name}`;$('.game-progress span').style.width=`${duration?Math.min(100,elapsed/duration*100):Math.min(100,(elapsed%45000)/450)}%`;}
function frame(t){
 if(!running)return;
 if(paused){last=t;requestAnimationFrame(frame);return;}
 const delta=Math.min(32,t-last||16);last=t;elapsed+=delta;
 const stage=Math.floor(elapsed/45000);speed=Math.min(difficultyConfig.maxSpeed,difficultyConfig.baseSpeed+stage*difficultyConfig.step);
 drawRiver(t);
 const targetX=laneX(lane,PLAYER_Y);drawDuck(targetX,PLAYER_Y,1.12,level().duck);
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
