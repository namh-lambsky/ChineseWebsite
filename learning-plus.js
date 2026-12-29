(() => {
  "use strict";
  const $p=s=>document.querySelector(s);
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let panel=null, tab="", activity="stories", writer=null;
  let recording=null,stream=null,recordingUrl=null,dictWord=null,exam=null,scenario=0,turn=0,selectedTokens=[];
  const dateKey=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
  const dayKey=()=>dateKey(new Date());
  const previousDay=k=>{const d=new Date(k+"T12:00:00");d.setDate(d.getDate()-1);return dateKey(d);};
  function lp() {
    const p=state.learningPlus ||= {};
    p.days ||= {}; p.events ||= []; p.badges ||= {}; p.cards ||= {};
    p.goal ||= 10; p.weekGoal ||= 70; p.font ||= 1; p.name ||= "";
    return p;
  }
  function daily() {return lp().days[dayKey()] ||= {reviews:0,correct:0,attempts:0,seconds:0,writing:0,listening:0};}
  function persist(){saveState();}
  let noticeTimer;
  function message(text) {
    const el=$p("#lpNotice");if(!el)return;
    el.textContent=text;el.hidden=!text;clearTimeout(noticeTimer);
    noticeTimer=setTimeout(()=>{el.hidden=true;},3500);
  }
  function event(kind,correct,word) {
    const p=lp(),d=daily();
    d.activities=(d.activities||0)+1;
    if(kind==="writing")d.writing=(d.writing||0)+1;
    if(kind==="listening")d.listening=(d.listening||0)+1;
    if(typeof correct==="boolean"){d.attempts=(d.attempts||0)+1;if(correct)d.correct=(d.correct||0)+1;}
    p.events.push({at:Date.now(),kind,correct,word});
    if(p.events.length>1500)p.events.splice(0,p.events.length-1500);
    if(d.activities>=p.goal)p.badges.goal=true;
    persist();
  }
  function streak() {
    const days=lp().days;
    const active=k=>days[k] && (days[k].attempts || days[k].reviews || days[k].writing || days[k].seconds || days[k].activities);
    let k=dayKey(),n=0;if(!active(k))k=previousDay(k);
    while(active(k)&&n<10000){n++;k=previousDay(k);}return n;
  }
  const allWords=()=>[...WORD_MAP.values()];
  const say=(text,rate=.8)=>{if("speechSynthesis" in window)speakZH(text,rate);else message("Este navegador no ofrece voz sintetizada.");};
  const btn=(act,label,extra="")=>'<button type="button" class="btn btn-sm" data-lpact="'+act+'" '+extra+'>'+label+'</button>';

  function clean(s){return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\s\p{P}\p{Z}]/gu,"");}
  function shuffle(a){a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
  function buildSentences(){
    const out=[],seen=new Set();
    function add(hz,es="",py="",source=""){
      if(typeof hz!=="string")return;
      const parts=hz.match(/[^。！？!?]+[。！？!?]?/g)||[];
      for(let part of parts){
        part=part.trim().replace(/^[“”‘’：，、]+|[“”‘’]+$/g,"");
        const key=clean(part);
        if((part.match(/[\u3400-\u9fff]/g)||[]).length<2||seen.has(key))continue;
        const reading=(parts.length===1?py:"") || window.HSK_PINYIN?.[han(part)] || "";
        seen.add(key);out.push({hz:part,es:parts.length===1?es:"",py:reading,source});
      }
    }
    (window.HSK_DAILY_PHRASES||[]).forEach(x=>add(x.hz,x.es,x.py,"Frases"));
    DAYS.forEach(d=>{
      (d.examples||[]).forEach(x=>add(x[0],x[2],x[1],"Estudio"));
      if(d.builder?.answer)add(d.builder.answer.join(""),d.builder.es,"","Estudio");
    });
    STORIES.forEach(x=>add(x.raw,x.es,x.pinyin,"Historias"));
    grammar.forEach(x=>add(x.answer,x.es,"","Gramática"));
    talks.forEach(t=>t.lines.forEach(x=>add(x.hz,x.es,"",t.name)));
    return out;
  }

  function randomItem(kind,mode){
    const key=kind+":"+mode;
    if(!bags.get(key)?.length){
      const pool=mode==="sentence"?sentenceBank:allWords().map(w=>({hz:w[0],py:w[1],es:w[2],source:"Glosario"}));
      bags.set(key,shuffle(pool));
    }
    return bags.get(key).pop();
  }
  let dictMode="sentence",voiceMode="sentence",voiceCurrent=null,recognition=null;
  function renderListen(){
    dictWord=randomItem("dict",dictMode);
    panel.innerHTML='<h3>Dictados aleatorios</h3><p>Escucha y escribe el hanzi o el pinyin cuando esté disponible.</p>'+
      '<label>Contenido <select id="lpDictMode"><option value="sentence">Oraciones</option><option value="word">Palabras</option></select></label>'+
      '<p class="small">Banco de '+sentenceBank.length+' oraciones · '+esc(dictWord.source)+'</p>'+
      '<div class="row">'+btn("dictsay","🔊 Escuchar")+btn("dictslow","Lento")+'</div>'+
      '<form id="lpDictForm"><input id="lpDictInput" autocomplete="off" placeholder="Tu respuesta" required><button class="btn" type="submit">Comprobar</button></form>'+
      '<p id="lpDictResult"></p>'+btn("dictnext","Siguiente al azar");
    $p("#lpDictMode").value=dictMode;
    $p("#lpDictMode").onchange=e=>{dictMode=e.target.value;renderListen();};
    $p("#lpDictForm").onsubmit=e=>{
      e.preventDefault();if(!dictWord)return;
      const v=clean($p("#lpDictInput").value),ok=v===clean(dictWord.hz)||!!dictWord.py&&v===clean(dictWord.py);
      $p("#lpDictResult").textContent=(ok?"✓ Correcto. ":"Respuesta: ")+dictWord.hz+
        (dictWord.py?" · "+dictWord.py:"")+(dictWord.es?" · "+dictWord.es:"");
      $p("#lpDictForm button").disabled=true;event("listening",ok,dictWord.hz);
    };
  }
  function renderVoice(){
    if(!voiceCurrent)voiceCurrent=randomItem("voice",voiceMode);
    panel.innerHTML='<h3>Pronunciación</h3><label>Contenido <select id="lpVoiceMode"><option value="sentence">Oraciones al azar</option><option value="word">Palabras</option></select></label>'+
      (voiceMode==="word"?'<label>Palabra <select id="lpVoiceWord">'+allWords().map(w=>'<option value="'+esc(w[0])+'">'+esc(w[0]+" · "+w[1])+'</option>').join("")+'</select></label>':"")+
      '<div class="lp-card"><div class="lp-hanzi">'+esc(voiceCurrent.hz)+'</div><p>'+esc(voiceCurrent.py||"")+'</p><p>'+esc(voiceCurrent.es||"")+'</p></div>'+
      '<div class="row lp-actions">'+btn("voicesay","🔊 Modelo")+btn("voicenext","Siguiente al azar")+btn("voicecheck","🎙️ Pronunciar con micrófono")+'</div>'+
      '<p class="small">El reconocimiento depende del navegador y puede usar sus servicios en línea. Compara la transcripción, no califica los tonos.</p>'+
      '<div class="row lp-actions">'+btn("record","● Grabar voz")+btn("stoprec","Detener")+btn("playrec","▶ Escucharme")+'</div>'+
      '<p id="lpVoiceStatus" class="small">La grabación permanece en esta sesión.</p><p id="lpVoiceResult" role="status"></p><audio id="lpAudio" controls></audio>'+
      '<div class="row">'+btn("voiceok","Me salió bien")+btn("voiceagain","Necesito practicar")+'</div>';
    $p("#lpVoiceMode").value=voiceMode;
    $p("#lpVoiceMode").onchange=e=>{stopRecording();clearVoiceClip();voiceMode=e.target.value;voiceCurrent=null;renderVoice();};
    if(voiceMode==="word"){
      $p("#lpVoiceWord").value=voiceCurrent.hz;
      $p("#lpVoiceWord").onchange=e=>{
        stopRecording();clearVoiceClip();const w=WORD_MAP.get(e.target.value);
        if(w)voiceCurrent={hz:w[0],py:w[1],es:w[2],source:"Glosario"};renderVoice();
      };
    }
    if(recordingUrl)$p("#lpAudio").src=recordingUrl;
  }
  function clearVoiceClip(){if(recordingUrl){URL.revokeObjectURL(recordingUrl);recordingUrl=null;}}
  function stopRecognition(){if(recognition){recognition.abort();recognition=null;}}
  function han(s){return (String(s||"").match(/[\u3400-\u9fff]/g)||[]).join("");}
  function distance(a,b){
    let row=Array.from({length:b.length+1},(_,i)=>i);
    for(let i=1;i<=a.length;i++){
      const next=[i];
      for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
      row=next;
    }
    return row[b.length];
  }
  function recognizeVoice(){
    const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Rec){message("Este navegador no ofrece reconocimiento. Puedes grabarte y comparar.");return;}
    stopRecording();stopRecognition();
    const r=new Rec(),target=han(voiceCurrent.hz);recognition=r;r.lang="zh-CN";r.interimResults=true;r.continuous=false;
    r.onresult=e=>{
      const text=Array.from(e.results).map(x=>x[0].transcript).join("");
      const box=$p("#lpVoiceResult");if(!box)return;
      box.textContent="Transcripción · "+text;
      if(e.results[e.results.length-1].isFinal){
        const got=han(text),ok=got===target,similarity=Math.max(0,Math.round(100*(1-distance(target,got)/Math.max(target.length,got.length,1))));
        box.textContent+=" · "+(ok?"Coincide con el texto.":"Similitud de texto: "+similarity+"%.");
        event("voice",ok,voiceCurrent.hz);
      }
    };
    r.onerror=e=>{if(e.error!=="aborted")message("No se pudo reconocer la voz. Revisa el permiso del micrófono.");};
    r.onend=()=>{if(recognition===r)recognition=null;};
    try{r.start();message("Escuchando tu voz…");}catch{recognition=null;message("No se pudo iniciar el micrófono.");}
  }
  async function startRecording() {
    stopRecognition();
    if(recording) return;
    if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { message("La grabación requiere un navegador compatible y permiso de micrófono."); return; }
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(tab!=="voice" || state.activeView!=="stories" || activity!=="voice") { stream.getTracks().forEach(t=>t.stop()); stream=null; return; }
      const chunks=[],target=voiceCurrent?.hz; recording=new MediaRecorder(stream);
      recording.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
      recording.onstop=()=>{
        if(voiceCurrent?.hz===target) {
          if(recordingUrl) URL.revokeObjectURL(recordingUrl);
          recordingUrl=URL.createObjectURL(new Blob(chunks,{type:recording?.mimeType || "audio/webm"}));
          if($p("#lpAudio")) $p("#lpAudio").src=recordingUrl;
        }
        stream?.getTracks().forEach(t=>t.stop()); stream=null; recording=null;
      };
      recording.start(); message("Grabando…");
    } catch { stream?.getTracks().forEach(t=>t.stop()); stream=null; recording=null; message("No se pudo acceder al micrófono. Revisa el permiso del navegador."); }
  }
  function stopRecording() { stopRecognition(); if(recording && recording.state==="recording") recording.stop(); }
  const toneSets=[
    ["妈","mā",1],["麻","má",2],["马","mǎ",3],["骂","mà",4],
    ["八","bā",1],["拔","bá",2],["把","bǎ",3],["爸","bà",4]
  ];
  let toneItem=null;
  function renderTones() {
    toneItem=toneSets[Math.floor(Math.random()*toneSets.length)];
    panel.innerHTML='<h3>Reconocer tonos</h3><p>Escucha y elige el tono de la sílaba.</p>'+btn("tonesay","🔊 Escuchar")+
      '<div class="row lp-actions">'+[1,2,3,4].map(n=>btn("tone"+n,n+".º tono")).join("")+'</div><p id="lpToneResult"></p>'+btn("tonenext","Siguiente");
  }
  const grammar=[
    {es:"Soy estudiante.",tokens:["学生","我","是"],answer:"我是学生"},
    {es:"¿Dónde está la biblioteca?",tokens:["哪里","图书馆","在"],answer:"图书馆在哪里"},
    {es:"Quiero beber té.",tokens:["茶","想","我","喝"],answer:"我想喝茶"},
    {es:"Hoy hace frío.",tokens:["冷","今天","很"],answer:"今天很冷"},
    {es:"Vamos juntos en metro.",tokens:["地铁","一起","我们","坐"],answer:"我们一起坐地铁"},
    ...window.HSK_GRAMMAR_EXTRA
  ];
  const talks=window.HSK_DIALOGUES;
  let grammarIdx=0,grammarOrder=[],talkTranslation=true;
  function renderGrammar(){
    selectedTokens=[];const g=grammar[grammarIdx%grammar.length];grammarOrder=shuffle(g.tokens);
    panel.innerHTML='<h3>Construir oraciones</h3><p>'+esc(g.es)+'</p><p class="small">Oración '+(grammarIdx%grammar.length+1)+' / '+grammar.length+'</p>'+
      '<div id="lpSentence" class="lp-card">Toca las palabras en orden.</div>'+
      '<div class="row lp-actions">'+grammarOrder.map((v,i)=>btn("token",esc(v),'data-index="'+i+'"')).join("")+'</div>'+
      '<div class="row">'+btn("gramcheck","Comprobar")+btn("gramreset","Borrar")+btn("gramnext","Siguiente")+'</div><p id="lpGramResult"></p>'+
      '<details><summary>Comparar palabras parecidas</summary><p>会 · saber hacer algo. 可以 · tener permiso o ser posible. 能 · tener capacidad o posibilidad.</p>'+
      '<div class="row">'+["会","可以","能"].map(c=>btn("compare",c,'data-word="'+c+'"')).join("")+'</div></details>';
  }
  function renderTalk(){
    const t=talks[scenario];
    panel.innerHTML='<h3>Conversaciones</h3><label>Situación <select id="lpScenario">'+talks.map((x,i)=>'<option value="'+i+'" '+(i===scenario?"selected":"")+'>'+esc(x.name)+'</option>').join("")+'</select></label>'+
      '<p class="small">Turno '+(turn+1)+' / '+t.lines.length+'</p><div class="lp-chat">'+
      t.lines.slice(0,turn+1).map((l,i)=>'<div class="lp-bubble '+(i%2?"right":"left")+'"><span class="lp-avatar">'+t.avatars[i%2]+'</span>'+
        '<div><div class="lp-hanzi">'+esc(l.hz)+'</div><p class="small">'+esc(l.py||"")+'</p>'+(talkTranslation?'<p>'+esc(l.es)+'</p>':"")+
        btn("talkline","🔊",'data-index="'+i+'"')+'</div></div>').join("")+'</div>'+
      '<div class="row lp-actions">'+btn("talktrans",talkTranslation?"Ocultar traducción":"Ver traducción")+
      btn("talknext","Siguiente turno",turn===t.lines.length-1?"disabled":"")+btn("talkreset","Reiniciar")+'</div>';
    $p("#lpScenario").onchange=e=>{scenario=Number(e.target.value);turn=0;renderTalk();};
  }
  let clozeIndex=0,clozeState=null;
  const clozeTalks=talks.slice(4);
  function initCloze(){
    const t=clozeTalks[clozeIndex];
    clozeState={filled:{},active:0,bank:shuffle(t.blanks.map((b,i)=>({word:b.word,id:i}))),graded:false};
  }
  function renderCloze(){
    if(!clozeState)initCloze();
    const t=clozeTalks[clozeIndex],cs=clozeState;
    panel.innerHTML='<h3>Completar conversaciones</h3><label>Diálogo <select id="lpClozeSelect">'+clozeTalks.map((x,i)=>'<option value="'+i+'" '+(i===clozeIndex?"selected":"")+'>'+esc(x.name)+'</option>').join("")+'</select></label>'+
      '<p class="small">Selecciona un hueco y luego una palabra del banco.</p><div class="lp-chat">'+
      t.lines.map((l,i)=>{
        const bi=t.blanks.findIndex(b=>b.line===i),b=t.blanks[bi];
        let hz=esc(l.hz);
        if(b){
          const v=cs.filled[bi],correct=v===b.word;
          const slot=btn("clozeslot",v?esc(v):"___",'data-index="'+bi+'" aria-pressed="'+(cs.active===bi)+'"');
          hz=esc(l.hz.slice(0,l.hz.indexOf(b.word)))+slot+esc(l.hz.slice(l.hz.indexOf(b.word)+b.word.length));
          if(cs.graded)hz+='<span class="small">'+(correct?" ✓":" · "+esc(b.word))+'</span>';
        }
        return '<div class="lp-bubble '+(i%2?"right":"left")+'"><span class="lp-avatar">'+t.avatars[i%2]+'</span><div class="lp-hanzi">'+hz+'</div></div>';
      }).join("")+'</div><div class="row lp-actions">'+cs.bank.map(b=>btn("clozeword",esc(b.word),'data-index="'+b.id+'" '+(Object.values(cs.filled).includes(b.word)?"disabled":""))).join("")+'</div>'+
      '<div class="row">'+btn("clozecheck","Comprobar")+btn("clozereset","Reiniciar")+btn("clozenext","Otro diálogo")+'</div>'+
      '<p id="lpClozeResult">'+(cs.graded?esc(t.blanks.filter((b,i)=>cs.filled[i]===b.word).length+" / "+t.blanks.length+" correctas."):"")+'</p>';
    $p("#lpClozeSelect").onchange=e=>{clozeIndex=Number(e.target.value);clozeState=null;renderCloze();};
  }
  function actCloze(act,el){
    const t=clozeTalks[clozeIndex],cs=clozeState;
    if(act==="clozeslot"){cs.active=Number(el.dataset.index);if(cs.filled[cs.active])delete cs.filled[cs.active];cs.graded=false;}
    if(act==="clozeword"){
      const word=t.blanks[Number(el.dataset.index)].word;
      if(Object.values(cs.filled).includes(word))return;
      cs.filled[cs.active]=word;cs.graded=false;
      const next=t.blanks.findIndex((b,i)=>!cs.filled[i]);if(next>=0)cs.active=next;
    }
    if(act==="clozecheck"){
      if(Object.keys(cs.filled).length!==t.blanks.length){message("Completa todos los huecos primero.");return;}
      if(!cs.graded){const ok=t.blanks.every((b,i)=>cs.filled[i]===b.word);event("dialogue",ok,t.name);}
      cs.graded=true;
    }
    if(act==="clozereset"){initCloze();}
    if(act==="clozenext"){clozeIndex=(clozeIndex+1)%clozeTalks.length;initCloze();}
    renderCloze();
  }

  const sentenceBank=buildSentences(), bags=new Map();
  function startExam() {
    const pool=allWords().filter(w=>w[0].length<5);
    const picked=[...pool].sort(()=>Math.random()-.5).slice(0,10);
    exam={items:picked.map((w,i)=>{
      const others=pool.filter(x=>x[2]!==w[2]).sort(()=>Math.random()-.5);
      const opts=[w,...others.filter((x,j,a)=>a.findIndex(y=>y[2]===x[2])===j).slice(0,3)].sort(()=>Math.random()-.5);
      return {w,opts,audio:i<5};
    }),index:0,score:0,answered:false};
  }
  function renderExam() {
    if(!exam) { panel.innerHTML='<h3>Examen de práctica</h3><p>Diez preguntas de lectura y escucha.</p>'+btn("examstart","Iniciar examen"); return; }
    if(exam.index>=exam.items.length) {
      panel.innerHTML='<h3>Resultado</h3><div class="lp-card">Aciertos '+exam.score+' / '+exam.items.length+'</div>'+btn("examstart","Repetir examen"); return;
    }
    const q=exam.items[exam.index];
    panel.innerHTML='<p>Pregunta '+(exam.index+1)+' / '+exam.items.length+' · '+(q.audio?"Escucha":"Lectura")+'</p>'+
      (q.audio?btn("examsay","🔊 Escuchar"): '<div class="lp-hanzi">'+esc(q.w[0])+'</div>')+
      '<div class="lp-options">'+q.opts.map((o,i)=>btn("examanswer",esc(o[2]),'data-index="'+i+'" '+(exam.answered?"disabled":""))).join("")+'</div>'+
      '<p id="lpExamResult"></p>'+(exam.answered?btn("examnext","Siguiente"):"");
  }
  function renderStats() {
    const p=lp(), d=daily(), days=Object.values(p.days);
    const sum=k=>days.reduce((a,x)=>a+(x[k]||0),0);
    const attempts=sum("attempts"), correct=sum("correct");
    const hard=[...new Set([
      ...Object.entries(p.cards).filter(([,v])=>v.grade===0).map(([k])=>k),
      ...p.events.filter(e=>e.correct===false && e.word).map(e=>e.word)
    ])];
    panel.innerHTML='<h3>Estadísticas</h3><div class="lp-grid">'+[
      ["Días completados",Object.values(state.completedDays).filter(Boolean).length+"/21"],
      ["Palabras dominadas",Object.values(state.masteredWords).filter(Boolean).length],
      ["Precisión",attempts?Math.round(100*correct/attempts)+"%":"Sin datos"],
      ["Racha de estudio",streak()+" días"],["Tiempo registrado",Math.round(sum("seconds")/60)+" min"],
      ["Actividades hoy",(d.activities||0)+"/"+p.goal],["Dictados",sum("listening")],["Trazos completados",sum("writing")]
    ].map(([a,b])=>'<div class="lp-stat"><span>'+a+'</span><strong>'+b+'</strong></div>').join("")+'</div>'+
      '<h4>Actividad de los últimos 7 días</h4><div class="lp-chart">'+weekDays().map(k=>{
        const n=p.days[k]?.activities || 0;
        return '<div><span>'+k.slice(5)+'</span><meter min="0" max="'+Math.max(p.goal,n)+'" value="'+n+'"></meter><b>'+n+'</b></div>';
      }).join("")+'</div><details><summary>Historial de actividad</summary><p>'+esc(Object.keys(p.days).sort().reverse().slice(0,30).map(k=>k+" · "+(p.days[k].activities||0)+" actividades").join(" | ") || "Sin actividad")+'</p></details>'+
      '<h4>Palabras para reforzar</h4><p>'+esc(hard.slice(0,20).join(" · ") || "Aún no hay errores registrados.")+'</p>';
  }
  function weekDays() {
    let k=dayKey(), a=[];
    for(let i=0;i<7;i++){a.unshift(k);k=previousDay(k);}
    return a;
  }

  function guide(host,word) {
    if(!host || host.dataset.ready)return;
    const chars=[...new Set(Array.from(word).filter(c=>window.LP_HANZI_DATA?.[c]))];
    host.dataset.ready="1";
    if(!chars.length){host.textContent="No hay trazos disponibles para este carácter.";return;}
    host.innerHTML='<label>Carácter <select class="lp-guide-char">'+chars.map(c=>'<option>'+esc(c)+'</option>').join("")+'</select></label>'+
      '<div class="lp-guide-target"></div><div class="row"><button type="button" class="btn btn-sm lp-animate">Ver trazos</button><button type="button" class="btn btn-sm lp-quiz">Practicar</button></div><p class="lp-guide-status small"></p>';
    const target=host.querySelector(".lp-guide-target"), select=host.querySelector("select"), status=host.querySelector(".lp-guide-status");
    let w;
    const create=()=>{
      target.replaceChildren();status.textContent="";
      w=HanziWriter.create(target,select.value,{width:200,height:200,padding:12,showOutline:true,
        strokeColor:"#00a9ba",outlineColor:"#a9b6c6",drawingColor:"#e33d61",
        charDataLoader:c=>window.LP_HANZI_DATA[c]});
    };
    select.onchange=create;create();
    host.querySelector(".lp-animate").onclick=()=>w.animateCharacter();
    host.querySelector(".lp-quiz").onclick=()=>w.quiz({
      onMistake:()=>{status.textContent="Intenta seguir el trazo indicado.";},
      onComplete:()=>{status.textContent="✓ Carácter completado.";event("writing",true,select.value);}
    });
  }
  function renderActivityWrite() {
    panel.innerHTML='<h3>Trazos guiados</h3><label>Palabra <select id="lpWriteWord">'+allWords().map(w=>'<option value="'+esc(w[0])+'">'+esc(w[0]+" · "+w[2])+'</option>').join("")+'</select></label><div id="lpWriteGuide" class="lp-guide"></div>';
    const select=$p("#lpWriteWord"), host=$p("#lpWriteGuide");
    const refresh=()=>{delete host.dataset.ready;guide(host,select.value);};
    select.onchange=refresh;refresh();
  }
  function showActivity(id) {
    if(activity==="voice" && id!=="voice")stopRecording();
    activity=id;tab=id;
    const artNames={stories:"historias",listen:"dictados",voice:"voz",write:"trazos",grammar:"gramatica",tones:"tonos",cloze:"completar"};
    const art=$p("#lpActivityArt");art.src="./assets/activities/gato-"+artNames[id]+".svg";
    art.alt="Gato naranja · "+({stories:"leyendo",listen:"escuchando un dictado",voice:"practicando voz",write:"escribiendo",grammar:"ordenando palabras",tones:"practicando tonos",cloze:"completando un diálogo"})[id];
    $p("#lpStoryContent").hidden=id!=="stories";
    $p("#lpActivityPanel").hidden=id==="stories";
    document.querySelectorAll("[data-lpactivity]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.lpactivity===id)));
    if(id==="stories")return;
    panel=$p("#lpActivityPanel");
    if(id==="listen")renderListen();
    if(id==="voice")renderVoice();
    if(id==="write")renderActivityWrite();
    if(id==="grammar")renderGrammar();
    if(id==="tones")renderTones();
    if(id==="cloze")renderCloze();
  }
  function renderProfile() {
    const p=lp();
    $p("#lpProfileName").value=p.name;
    const photo=$p("#lpProfilePhoto");
    if(p.photo){photo.src=p.photo;photo.hidden=false;}else{photo.removeAttribute("src");photo.hidden=true;}
    panel=$p("#lpProfileStats");renderStats();
    $p("#lpGoalInput").value=p.goal;
    $p("#lpWeekInput").value=p.weekGoal;
    updateGoals();drawCertificate();
  }
  function updateGoals() {
    const p=lp(),d=daily(),n=d.activities||0;
    $p("#lpGoalProgress").textContent=n+" / "+p.goal+" actividades hoy";
    $p("#lpGoalFill").style.width=Math.min(100,100*n/p.goal)+"%";
    $p("#lpWeekProgress").textContent=weekDays().reduce((a,k)=>a+(p.days[k]?.activities||0),0)+" / "+p.weekGoal+" en los últimos 7 días";
    const done=Object.values(state.completedDays).filter(Boolean).length;
    const words=Object.values(state.masteredWords).filter(Boolean).length;
    $p("#lpBadges").textContent=[n>=p.goal?"🏆 Meta diaria":"○ Meta diaria",words>=50?"🏆 50 palabras":"○ 50 palabras",done>=21?"🏆 Curso completo":"○ Curso completo"].join(" · ");
  }
  function drawCertificate() {
    const canvas=$p("#lpCertificate"),ctx=canvas.getContext("2d"),W=1600,H=1100;
    const p=lp(),name=p.name.trim()||"Nombre del estudiante";
    const complete=Object.values(state.completedDays).filter(Boolean).length>=21;
    const grad=ctx.createLinearGradient(0,0,W,H);
    grad.addColorStop(0,"#fff9e8");grad.addColorStop(.5,"#f8ebc9");grad.addColorStop(1,"#fff7df");
    ctx.fillStyle=grad;ctx.fillRect(0,0,W,H);
    ctx.strokeStyle="#d7bd78";ctx.lineWidth=1;
    for(let i=0;i<32;i++){
      ctx.beginPath();ctx.moveTo(50,820+i*5);
      ctx.bezierCurveTo(350,730+i*6,510,1030+i*2,800,900+i*4);
      ctx.bezierCurveTo(1120,760+i*5,1300,860+i*5,1550,780+i*5);ctx.stroke();
    }
    ctx.strokeStyle="#17304a";ctx.lineWidth=14;ctx.strokeRect(28,28,W-56,H-56);
    ctx.strokeStyle="#b58d37";ctx.lineWidth=4;ctx.strokeRect(49,49,W-98,H-98);
    ctx.lineWidth=2;ctx.strokeRect(64,64,W-128,H-128);
    for(const [x,y,sx,sy] of [[70,70,1,1],[1530,70,-1,1],[70,1030,1,-1],[1530,1030,-1,-1]]){
      ctx.save();ctx.translate(x,y);ctx.scale(sx,sy);ctx.strokeStyle="#b58d37";ctx.lineWidth=5;
      ctx.beginPath();ctx.moveTo(0,110);ctx.lineTo(0,0);ctx.lineTo(110,0);ctx.stroke();
      ctx.strokeRect(12,12,30,30);ctx.strokeRect(24,24,30,30);ctx.restore();
    }
    const center=(txt,y,font,color)=>{ctx.font=font;ctx.fillStyle=color;ctx.textAlign="center";ctx.fillText(txt,W/2,y);};
    center("汉",159,'bold 72px "Microsoft YaHei", serif',"#a51f32");
    center("HSK NEON 21 UNIVERSITY",224,'bold 48px Georgia, serif',"#17304a");
    center("CERTIFICADO DE ESTUDIO",322,'bold 64px Georgia, serif',"#17304a");
    center(complete?"Reconocimiento de finalización":"Reconocimiento de participación",382,'italic 32px Georgia, serif',"#8d6825");
    center("Se reconoce a",465,'30px Georgia, serif',"#24364a");
    let size=68;ctx.font="italic "+size+"px Georgia, serif";
    while(ctx.measureText(name).width>1250 && size>25){size--;ctx.font="italic "+size+"px Georgia, serif";}
    center(name,558,"italic "+size+"px Georgia, serif","#17304a");
    ctx.strokeStyle="#b58d37";ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(360,585);ctx.lineTo(1240,585);ctx.stroke();
    center(complete?"Por completar el programa de 21 días de mandarín HSK 1.":"Por su participación en el programa de mandarín HSK 1.",657,'30px Georgia, serif',"#24364a");
    ctx.textAlign="center";ctx.fillStyle="#24364a";ctx.font="26px Georgia, serif";
    ctx.fillText(new Date().toLocaleDateString("es",{year:"numeric",month:"long",day:"numeric"}),360,885);
    ctx.beginPath();ctx.moveTo(190,907);ctx.lineTo(530,907);ctx.stroke();
    ctx.fillText("Fecha",360,946);
    ctx.font="italic bold 58px Georgia, serif";ctx.fillStyle="#17304a";ctx.fillText("DATS",1110,870);
    ctx.beginPath();ctx.moveTo(925,907);ctx.lineTo(1295,907);ctx.stroke();
    ctx.font="25px Georgia, serif";ctx.fillText("DATS · Director y propietario",1110,946);
    ctx.save();ctx.translate(750,851);ctx.rotate(-.12);ctx.strokeStyle="#a51f32";ctx.fillStyle="#a51f32";ctx.lineWidth=5;
    for(const r of [62,51]){ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.stroke();}
    ctx.font='bold 40px "Microsoft YaHei", serif';ctx.fillText("汉",0,15);
    ctx.font="bold 13px Georgia, serif";ctx.fillText("NEON 21",0,39);ctx.restore();
    $p("#lpDownload").disabled=!p.name.trim();
  }
  async function setPhoto(file) {
    if(!file)return;
    if(!file.type.startsWith("image/")){message("Selecciona una imagen.");return;}
    const url=URL.createObjectURL(file),img=new Image();
    try {
      await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});
      const c=document.createElement("canvas");c.width=c.height=240;
      const side=Math.min(img.naturalWidth,img.naturalHeight);
      c.getContext("2d").drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,240,240);
      lp().photo=c.toDataURL("image/jpeg",.8);persist();renderProfile();message("Foto guardada.");
    }catch{message("No se pudo abrir la imagen.");}
    finally{URL.revokeObjectURL(url);}
  }
  function applySettings() {
    const p=lp();
    document.documentElement.style.setProperty("--lp-hanzi-size",(2.1*p.font)+"rem");
    document.documentElement.style.setProperty("--lp-scale",p.font);
    $p("#lpFixedBar").hidden=!(p.fixed && state.activeView==="study");
  }
  async function micPermission() {
    const status=$p("#lpMicStatus");
    if(!navigator.mediaDevices?.getUserMedia){status.textContent="Micrófono no disponible en este contexto.";return;}
    try {
      const s=await navigator.mediaDevices.getUserMedia({audio:true});
      s.getTracks().forEach(t=>t.stop());
      status.textContent="Micrófono disponible para esta página.";
    }catch{status.textContent="No se concedió acceso. Revisa los permisos del navegador y del dispositivo.";}
  }
  function openSettings() {
    $p("#lpFont").value=lp().font;$p("#lpFixed").checked=!!lp().fixed;
    $p("#lpMicStatus").textContent="Puedes solicitar acceso al micrófono para practicar la voz.";
    $p("#lpSettings").showModal();
  }
  function action(act,el) {
    if(act.startsWith("cloze")){actCloze(act,el);return;}
    if(act==="dictsay" && dictWord)say(dictWord.hz);
    else if(act==="dictslow" && dictWord)say(dictWord.hz,.55);
    else if(act==="dictnext")renderListen();
    else if(act==="voicesay" && voiceCurrent)say(voiceCurrent.hz);
    else if(act==="voicenext"){stopRecording();clearVoiceClip();voiceCurrent=randomItem("voice",voiceMode);renderVoice();}
    else if(act==="voicecheck" && voiceCurrent)recognizeVoice();
    else if(act==="record")startRecording();
    else if(act==="stoprec"){stopRecording();message("Grabación detenida.");}
    else if(act==="playrec"){if(recordingUrl)$p("#lpAudio").play();else message("Graba primero tu voz.");}
    else if(act==="voiceok"||act==="voiceagain"){event("voice",act==="voiceok",voiceCurrent.hz);message("Valoración guardada.");}
    else if(act==="tonesay")say(toneItem[0],.7);
    else if(/^tone[1-4]$/.test(act)){
      const ok=Number(act[4])===toneItem[2];
      $p("#lpToneResult").textContent=(ok?"✓ Correcto. ":"Intenta de nuevo. ")+toneItem[1]+" · tono "+toneItem[2];
      event("tones",ok,toneItem[0]);
      panel.querySelectorAll('[data-lpact^="tone"]').forEach(b=>{if(/^tone[1-4]$/.test(b.dataset.lpact))b.disabled=true;});
    }
    else if(act==="tonenext")renderTones();
    else if(act==="token"){selectedTokens.push(grammarOrder[Number(el.dataset.index)]);el.disabled=true;$p("#lpSentence").textContent=selectedTokens.join("");}
    else if(act==="gramreset")renderGrammar();
    else if(act==="gramnext"){grammarIdx++;renderGrammar();}
    else if(act==="compare")say(el.dataset.word);
    else if(act==="gramcheck"){
      const g=grammar[grammarIdx%grammar.length],ok=selectedTokens.join("")===g.answer;
      $p("#lpGramResult").textContent=ok?"✓ Correcto":"Orden esperado: "+g.answer;
      el.disabled=true;event("grammar",ok,g.answer);
    }
    else if(act==="talkline")say(talks[scenario].lines[Number(el.dataset.index)].hz);
    else if(act==="talktrans"){talkTranslation=!talkTranslation;renderTalk();}
    else if(act==="talknext"){turn=Math.min(turn+1,talks[scenario].lines.length-1);renderTalk();}
    else if(act==="talkreset"){turn=0;renderTalk();}
    else if(act==="examstart"){startExam();renderExam();}
    else if(act==="examsay")say(exam.items[exam.index].w[0]);
    else if(act==="examanswer" && !exam.answered){
      const q=exam.items[exam.index],ok=q.opts[Number(el.dataset.index)][0]===q.w[0];
      exam.answered=true;if(ok)exam.score++;event("exam",ok,q.w[0]);renderExam();
      $p("#lpExamResult").textContent=(ok?"✓ Correcto. ":"Respuesta: ")+q.w[0]+" · "+q.w[2];
    }
    else if(act==="examnext"){exam.index++;exam.answered=false;renderExam();}
  }
  document.addEventListener("click",e=>{
    const a=e.target.closest("[data-lpactivity]");
    if(a){showActivity(a.dataset.lpactivity);return;}
    const b=e.target.closest("[data-lpact]");if(b)action(b.dataset.lpact,b);
  });
  const oldSwitch=switchView;
  switchView=function(view,ctx=null) {
    const previous=state.activeView;
    if(previous==="stories" && view!=="stories")stopRecording();
    if(view==="stories" && previous!=="stories")activity="stories";
    oldSwitch(view,ctx);
    if(view==="stories")showActivity(activity);
    if(view==="tools"){panel=$p("#lpTalkPanel");tab="talk";renderTalk();}
    if(view==="exam"){panel=$p("#lpExamPanel");tab="exam";renderExam();}
    if(view==="profile")renderProfile();
    if(view==="glossary")scheduleGuides();
    applySettings();
  };
  let guideFrame=0;
  function scheduleGuides(){
    if(guideFrame)return;
    guideFrame=requestAnimationFrame(()=>{
      guideFrame=0;
      document.querySelectorAll(".gloss-card.open .lp-guide:not([data-ready])").forEach(h=>guide(h,h.dataset.hanzi||""));
    });
  }
  new MutationObserver(mutations=>{
    if(state.activeView!=="glossary")return;
    if(mutations.some(m=>m.type==="attributes" && m.target.classList.contains("gloss-card") ||
      m.type==="childList" && [...m.addedNodes].some(n=>n.nodeType===1 && (n.matches?.(".gloss-card, .gloss-sec") || n.querySelector?.(".gloss-card")))))scheduleGuides();
  }).observe($p("#glossaryList"),{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});
  $p("#lpSettingsOpen").onclick=openSettings;
  $p("#lpSettingsClose").onclick=()=>$p("#lpSettings").close();
  $p("#lpMicRequest").onclick=micPermission;
  $p("#lpSettingsSave").onclick=()=>{
    lp().font=Number($p("#lpFont").value);lp().fixed=$p("#lpFixed").checked;
    persist();applySettings();$p("#lpSettings").close();message("Ajustes guardados.");
  };
  $p("#lpProfileName").oninput=e=>{lp().name=e.target.value.trim();persist();drawCertificate();};
  $p("#lpPhotoInput").onchange=e=>setPhoto(e.target.files[0]);
  $p("#lpPhotoRemove").onclick=()=>{delete lp().photo;persist();renderProfile();};
  $p("#lpGoalsSave").onclick=()=>{
    lp().goal=Math.max(1,Math.min(100,Number($p("#lpGoalInput").value)||10));
    lp().weekGoal=Math.max(1,Math.min(700,Number($p("#lpWeekInput").value)||70));
    persist();updateGoals();message("Metas guardadas.");
  };
  $p("#lpDownload").onclick=()=>{
    if(!lp().name.trim())return;
    const a=document.createElement("a");a.download="certificado-HSK-NEON-21.png";
    a.href=$p("#lpCertificate").toDataURL("image/png");a.click();
  };
  $p("#lpFixedToggle").onclick=()=>$p("#timerStartBtn").click();
  const timer=$p("#timerDisplay"),start=$p("#timerStartBtn");
  if(timer)new MutationObserver(()=>{$p("#lpFixedTime").textContent=timer.textContent;}).observe(timer,{childList:true,subtree:true,characterData:true});
  if(start)new MutationObserver(()=>{$p("#lpFixedToggle").textContent=start.textContent;}).observe(start,{childList:true,subtree:true,characterData:true});
  const feedback=$p("#quizFeedback");
  if(feedback){
    let last="";
    new MutationObserver(()=>{
      const txt=feedback.textContent.trim(),key=txt+"|"+($p("#quizHz")?.textContent||"");
      if(!txt){last="";return;}
      if(key!==last && (txt.startsWith("✓")||txt.startsWith("✗"))){last=key;event("quiz",txt.startsWith("✓"),$p("#quizHz")?.textContent);}
    }).observe(feedback,{childList:true,subtree:true,characterData:true});
  }
  setInterval(()=>{if(!document.hidden && state.activeView==="study"){daily().seconds=(daily().seconds||0)+15;persist();}},15000);
  applySettings();
  if("serviceWorker" in navigator && /^https?:$/.test(location.protocol) && window.isSecureContext)
    navigator.serviceWorker.register("./hsk-sw.js").catch(()=>{});
})();
