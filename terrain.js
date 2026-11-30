(() => {
  const $ = id => document.getElementById(id);
  const API = 'https://geog328-terrain-classroom.skwldnjs57.chatgpt.site';
  const sessionKey = 'geog328-terrain-group-v1';
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const tabs = ['tin','cloud','examples'];
  let auth = null, snapshot = null, pollTimer = null, pendingImageData = '';
  const panel = name => $(name + 'Panel');
  function activate(name) {
    for (const tab of tabs) {
      const active = tab === name;
      panel(tab).hidden = !active;
      $(tab + 'Tab').classList.toggle('active', active);
      $(tab + 'Tab').setAttribute('aria-selected', String(active));
    }
    history.replaceState(null, '', location.pathname + '?activity=' + name);
    window.scrollTo({top:0,behavior:'smooth'});
  }
  for (const tab of tabs) $(tab + 'Tab').addEventListener('click', () => activate(tab));
  const initial = new URL(location.href).searchParams.get('activity');
  if (tabs.includes(initial)) activate(initial);
  else activate('tin');

  const clamp = (v,min,max) => Math.max(min,Math.min(max,v));
  const lerp = (a,b,t) => a+(b-a)*t;
  const ramp=[[58,124,95],[104,161,98],[191,193,118],[156,112,72],[222,225,216]];
  function colour(value,min,max,alpha=1) {
    const t=clamp((value-min)/(max-min),0,.9999)*(ramp.length-1),i=Math.floor(t),f=t-i;
    const rgb=ramp[i].map((v,k)=>Math.round(lerp(v,ramp[i+1][k],f)));
    return `rgba(${rgb.join(',')},${alpha})`;
  }
  // Invented mountain landscape with several peaks, ridges, and broad lowlands.
  function elevation(x,y) {
    const peak=(cx,cy,sx,sy,height)=>height*Math.exp(-(((x-cx)/sx)**2+((y-cy)/sy)**2)/2);
    return 48 + peak(.30,.34,.14,.15,131) + peak(.61,.58,.15,.12,113)
      + peak(.72,.25,.10,.11,69) + peak(.45,.43,.27,.065,25)
      - peak(.49,.72,.12,.10,12);
  }
  function circumcircle(a,b,c){
    const d=2*(a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y));if(Math.abs(d)<1e-10)return null;
    const a2=a.x*a.x+a.y*a.y,b2=b.x*b.x+b.y*b.y,c2=c.x*c.x+c.y*c.y;
    const x=(a2*(b.y-c.y)+b2*(c.y-a.y)+c2*(a.y-b.y))/d,y=(a2*(c.x-b.x)+b2*(a.x-c.x)+c2*(b.x-a.x))/d;
    return {x,y,r2:(x-a.x)**2+(y-a.y)**2};
  }
  function triangulate(points){
    const p=[...points,{x:-10,y:-10},{x:0,y:20},{x:20,y:-10}],limit=points.length;
    let triangles=[[limit,limit+1,limit+2]];
    for(let i=0;i<limit;i++){
      const bad=[],edges=new Map();
      for(const triangle of triangles){const circle=circumcircle(...triangle.map(index=>p[index]));if(circle&&(p[i].x-circle.x)**2+(p[i].y-circle.y)**2<=circle.r2+1e-9)bad.push(triangle);}
      for(const triangle of bad)for(const [a,b] of [[triangle[0],triangle[1]],[triangle[1],triangle[2]],[triangle[2],triangle[0]]]){const key=[a,b].sort((x,y)=>x-y).join('-');edges.set(key,(edges.get(key)||0)+1);}
      triangles=triangles.filter(triangle=>!bad.includes(triangle));
      for(const [key,count] of edges)if(count===1){const [a,b]=key.split('-').map(Number);triangles.push([a,b,i]);}
    }
    return triangles.filter(triangle=>triangle.every(index=>index<limit));
  }
  function tinPoints(count,adaptive) {
    let seed=2166136261;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    const points=[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:1,y:1}];
    while(points.length<count){
      const x=.01+.98*rand(),y=.01+.98*rand();
      if(adaptive){
        const h=.012,dx=(elevation(clamp(x+h,0,1),y)-elevation(clamp(x-h,0,1),y))/(2*h);
        const dy=(elevation(x,clamp(y+h,0,1))-elevation(x,clamp(y-h,0,1)))/(2*h);
        const chance=.13+.87*clamp(Math.hypot(dx,dy)/380,0,1);
        if(rand()>chance)continue;
      }
      points.push({x,y});
    }
    for(const point of points)point.z=elevation(point.x,point.y);
    return {points,triangles:triangulate(points)};
  }
  const dem3dMesh=(()=>{
    const size=21,points=[],triangles=[];
    for(let r=0;r<size;r++)for(let c=0;c<size;c++){
      const x=(c+.5)/size,y=(r+.5)/size;
      points.push({x,y,z:elevation(x,y)});
    }
    for(let r=0;r<size-1;r++)for(let c=0;c<size-1;c++){
      const a=r*size+c,b=a+1,d=a+size,e=d+1;
      triangles.push([a,b,d],[b,e,d]);
    }
    return {points,triangles,gridSize:size};
  })();
  let currentMesh=null,viewYaw=-.78,viewPitch=.62;
  function drawMesh3d(canvas,mesh,mode) {
    if(!mesh)return;
    const wireframe=mode==='wire',regular=mode==='dem';
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    const {points,triangles,gridSize}=mesh;
    const cosY=Math.cos(viewYaw),sinY=Math.sin(viewYaw),cosP=Math.cos(viewPitch),sinP=Math.sin(viewPitch);
    const world=p=>({x:p.x-.5,y:p.y-.5,z:(p.z-45)/180*.72});
    const transform=p=>{const q=world(p),u=q.x*cosY-q.y*sinY,d=q.x*sinY+q.y*cosY;return {u,v:d*sinP-q.z*cosP,depth:d*cosP+q.z*sinP};};
    const corners=[{x:0,y:0,z:45},{x:1,y:0,z:45},{x:1,y:1,z:45},{x:0,y:1,z:45}];
    const transformed=[...points,...corners].map(transform);
    const us=transformed.map(p=>p.u),vs=transformed.map(p=>p.v);
    const midU=(Math.min(...us)+Math.max(...us))/2,midV=(Math.min(...vs)+Math.max(...vs))/2;
    const scale=Math.min((w-72)/(Math.max(...us)-Math.min(...us)),(h-60)/(Math.max(...vs)-Math.min(...vs)));
    const project=p=>({x:w/2+(p.u-midU)*scale,y:h/2+(p.v-midV)*scale,depth:p.depth});
    const top=transformed.slice(0,points.length).map(project),base=transformed.slice(points.length).map(project);
    ctx.clearRect(0,0,w,h);ctx.fillStyle=wireframe?'#faf7fc':'#f7faf6';ctx.fillRect(0,0,w,h);
    ctx.beginPath();base.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();
    ctx.fillStyle=wireframe?'#efe8f1':'#e2e8e1';ctx.fill();ctx.strokeStyle=wireframe?'#a38eae':'#a7b6aa';ctx.lineWidth=1.5;ctx.stroke();
    const order=triangles.map(triangle=>({triangle,depth:triangle.reduce((sum,i)=>sum+top[i].depth,0)/3})).sort((a,b)=>a.depth-b.depth);
    for(const {triangle} of order){
      const a=top[triangle[0]],b=top[triangle[1]],c=top[triangle[2]];
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(c.x,c.y);ctx.closePath();
      if(wireframe){ctx.fillStyle='rgba(133,91,155,.08)';ctx.fill();ctx.strokeStyle='#693c82bb';ctx.lineWidth=1.35;ctx.stroke();continue;}
      const pa=world(points[triangle[0]]),pb=world(points[triangle[1]]),pc=world(points[triangle[2]]);
      let nx=(pb.y-pa.y)*(pc.z-pa.z)-(pb.z-pa.z)*(pc.y-pa.y);
      let ny=(pb.z-pa.z)*(pc.x-pa.x)-(pb.x-pa.x)*(pc.z-pa.z);
      let nz=(pb.x-pa.x)*(pc.y-pa.y)-(pb.y-pa.y)*(pc.x-pa.x);
      if(nz<0){nx=-nx;ny=-ny;nz=-nz;}
      const norm=Math.hypot(nx,ny,nz)||1,light=clamp(.72+.25*(-.45*nx-.35*ny+.8*nz)/norm,.42,.98);
      const mean=triangle.reduce((sum,i)=>sum+points[i].z,0)/3;
      ctx.fillStyle=colour(mean,45,225);ctx.fill();
      ctx.fillStyle=`rgba(19,36,38,${((1-light)*.48).toFixed(3)})`;ctx.fill();
      if(!regular&&$('tinEdges').checked){ctx.strokeStyle='#183b3c66';ctx.lineWidth=.9;ctx.stroke();}
    }
    if(regular){
      ctx.strokeStyle='#234a5077';ctx.lineWidth=.8;
      for(let r=0;r<gridSize;r++){
        ctx.beginPath();for(let c=0;c<gridSize;c++){
          const p=top[r*gridSize+c];c?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);
        }ctx.stroke();
      }
      for(let c=0;c<gridSize;c++){
        ctx.beginPath();for(let r=0;r<gridSize;r++){
          const p=top[r*gridSize+c];r?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);
        }ctx.stroke();
      }
    }
    for(const i of [0,1,2,3]){
      const p=top[points.findIndex(q=>Math.abs(q.x-corners[i].x)<1e-9&&Math.abs(q.y-corners[i].y)<1e-9)];
      if(!p)continue;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(base[i].x,base[i].y);
      ctx.strokeStyle=wireframe?'#947da4aa':'#667e73aa';ctx.lineWidth=1;ctx.stroke();
    }
  }
  function renderTin3d(){drawMesh3d($('demSurface3d'),dem3dMesh,'dem');drawMesh3d($('tinWire3d'),currentMesh,'wire');drawMesh3d($('tinSurface3d'),currentMesh,'surface');}
  for(const canvas of [$('demSurface3d'),$('tinWire3d'),$('tinSurface3d')]){
    let last=null;
    canvas.addEventListener('pointerdown',event=>{last={x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);});
    canvas.addEventListener('pointermove',event=>{if(!last)return;viewYaw+=(event.clientX-last.x)*.009;viewPitch=clamp(viewPitch+(event.clientY-last.y)*.005,.18,1.35);last={x:event.clientX,y:event.clientY};renderTin3d();});
    for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>{last=null;});
    canvas.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();viewYaw+=(event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0)*.12;viewPitch=clamp(viewPitch+(event.key==='ArrowUp'?-1:event.key==='ArrowDown'?1:0)*.08,.18,1.35);renderTin3d();});
  }
  $('reset3d').addEventListener('click',()=>{viewYaw=-.78;viewPitch=.62;renderTin3d();});
  function renderTin(){
    const raster=$('rasterCanvas'),tin=$('tinCanvas'),a=raster.getContext('2d'),b=tin.getContext('2d'),w=550,h=550;
    const cells=21,min=45,max=225;
    a.clearRect(0,0,w,h);b.clearRect(0,0,w,h);
    for(let r=0;r<cells;r++)for(let c=0;c<cells;c++){
      a.fillStyle=colour(elevation((c+.5)/cells,(r+.5)/cells),min,max);
      a.fillRect(c*w/cells,r*h/cells,w/cells+1,h/cells+1);
    }
    a.strokeStyle='#ffffff66';a.lineWidth=.8;
    for(let i=0;i<=cells;i++){
      a.beginPath();a.moveTo(i*w/cells,0);a.lineTo(i*w/cells,h);a.stroke();
      a.beginPath();a.moveTo(0,i*h/cells);a.lineTo(w,i*h/cells);a.stroke();
    }
    const count=Number($('tinCount').value),adaptive=$('tinAdaptive').checked,{points,triangles}=tinPoints(count,adaptive);
    currentMesh={points,triangles};
    $('tinCountLabel').textContent=String(points.length);
    $('tinTriangleCount').textContent=`${triangles.length} triangles`;
    b.fillStyle='#e8ece1';b.fillRect(0,0,w,h);
    for(const triangle of triangles){
      const p=triangle.map(i=>points[i]);b.beginPath();b.moveTo(p[0].x*w,p[0].y*h);
      for(let i=1;i<3;i++)b.lineTo(p[i].x*w,p[i].y*h);b.closePath();
      b.fillStyle=colour(p.reduce((sum,v)=>sum+v.z,0)/3,min,max);b.fill();
      if($('tinEdges').checked){b.strokeStyle='#284e5077';b.lineWidth=.7;b.stroke();}
    }
    b.fillStyle='#173a39';b.strokeStyle='#fff';b.lineWidth=1;
    for(const point of points){b.beginPath();b.arc(point.x*w,point.y*h,2.8,0,Math.PI*2);b.fill();b.stroke();}
    renderTin3d();
  }
  for(const id of ['tinCount','tinAdaptive','tinEdges'])$(id).addEventListener('input',renderTin);
  renderTin();

  async function request(path,method='GET',body,code=''){
    const response=await fetch(API+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(code?{Authorization:'Bearer '+code}:{})},body:body?JSON.stringify(body):undefined});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Request failed');return result;
  }
  const status=(message,error=false)=>{$('groupStatus').textContent=message;$('groupStatus').classList.toggle('error',error);};
  function updateInstructorField(){
    const instructor=$('terrainGroupName').value.trim()==='GEOG328_instructor';
    $('instructorPasswordField').hidden=!instructor;
    $('terrainInstructorPassword').required=instructor;
    $('groupCodeField').hidden=instructor;
  }
  $('terrainGroupName').addEventListener('input',updateInstructorField);
  function show(role){$('groupEntry').hidden=!!role;$('groupStudent').hidden=role!=='student';$('groupInstructor').hidden=role!=='instructor';}
  function leave(){auth=null;snapshot=null;clearInterval(pollTimer);pollTimer=null;sessionStorage.removeItem(sessionKey);show(null);status('');}
  $('leaveStudent').addEventListener('click',leave);$('leaveInstructor').addEventListener('click',leave);
  function imageCard(item,removable=false){const image=item.image?`<img src="${escapeHtml(item.image)}" alt="Preview of ${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('Preview unavailable'))">`:'Preview unavailable';return `<article class="example-card"><div class="example-image">${image}</div><div class="example-body"><b>${escapeHtml(item.model)}</b><h4>${escapeHtml(item.title)}</h4><p>${escapeHtml(item.source||'Data source not yet identified')}</p><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Open source ↗</a>${removable?`<br><button class="secondary remove-example" data-id="${escapeHtml(item.id)}" type="button">Remove</button>`:''}</div></article>`;}
  function progress(examples){const counts=Object.fromEntries(['DTM','DSM','CHM'].map(model=>[model,examples.filter(item=>item.model===model).length]));return {counts,complete:Object.values(counts).every(count=>count>=1)};}
  function renderStudent(data){snapshot=data;const group=data.groups[0];if(!group){leave();return;}$('groupName').textContent=group.label;$('groupCode').textContent=auth.code;const p=progress(group.terrain.examples);$('exampleProgress').textContent=`${Object.entries(p.counts).map(([model,count])=>`${model}: ${count} / 1 minimum`).join(' · ')} · ${p.complete?'Complete':'Find the missing model examples'}`;$('exampleProgress').classList.toggle('complete',p.complete);$('studentExamples').innerHTML=group.terrain.examples.map(item=>imageCard(item,true)).join('')||'<p>No examples yet. Add a published source above.</p>';}
  function renderInstructor(data){snapshot=data;$('instructorCount').textContent=data.groups.length;$('instructorGroups').innerHTML=data.groups.map(group=>{const p=progress(group.terrain.examples);return `<article class="instructor-card"><h4>${escapeHtml(group.label)}</h4><p class="instructor-progress">${Object.entries(p.counts).map(([model,count])=>`${model} ${count}/1`).join(' · ')} · ${p.complete?'Complete':'In progress'}</p><div class="example-grid">${group.terrain.examples.map(item=>imageCard(item)).join('')||'<p>No examples yet.</p>'}</div></article>`;}).join('')||'<p>Waiting for groups to check in…</p>';}
  async function refresh(){if(!auth)return;try{const data=auth.role==='instructor'?await request('/instructor','POST',{groupName:'GEOG328_instructor',password:auth.password}):await request('/group','GET',null,auth.code);if(auth.role==='instructor')renderInstructor(data);else renderStudent(data);status('Connected · updates automatically.');}catch(error){if(auth.role==='instructor'&&/password|configured/i.test(error.message)){leave();status('Instructor access needs a valid password. Sign in again.',true);}else status(error.message,true);}}
  function startPolling(){clearInterval(pollTimer);pollTimer=setInterval(refresh,3000);}
  $('groupForm').addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.currentTarget),name=String(data.get('name')||'').trim(),code=String(data.get('code')||'').trim();status('Opening workspace…');try{if(name==='GEOG328_instructor'){const password=String(data.get('password')||'');const result=await request('/instructor','POST',{groupName:name,password});auth={role:'instructor',name,password};renderInstructor(result);sessionStorage.removeItem(sessionKey);}else{const result=code?await request('/join','POST',{name,code}):await request('/groups','POST',{name});auth={role:'student',name,code:code||result.groupCode};renderStudent(result);sessionStorage.setItem(sessionKey,JSON.stringify(auth));}event.currentTarget.reset();updateInstructorField();show(auth.role);startPolling();status('Connected · updates automatically.');}catch(error){status(error.message,true);}});
  function clearPendingImage(){pendingImageData='';$('exampleImagePreview').hidden=true;$('exampleImagePreview').removeAttribute('src');$('clearExampleImage').hidden=true;$('examplePaste').textContent='Paste an image here or choose a file';$('exampleImageFile').value='';}
  async function prepareImage(file){
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose a PNG, JPEG, or WebP image.');
    const bitmap=await createImageBitmap(file);
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    let maxWidth=480,maxHeight=300,quality=.72,image='';
    for(let attempt=0;attempt<6;attempt++){
      const scale=Math.min(1,maxWidth/bitmap.width,maxHeight/bitmap.height);
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      image=canvas.toDataURL('image/webp',quality);
      if(image.length<=35000)break;
      maxWidth=Math.round(maxWidth*.82);maxHeight=Math.round(maxHeight*.82);quality=Math.max(.4,quality-.08);
    }
    bitmap.close();
    if(image.length>35000)throw Error('This image cannot be reduced enough. Try a smaller image.');
    pendingImageData=image;$('exampleImagePreview').src=image;$('exampleImagePreview').hidden=false;$('clearExampleImage').hidden=false;$('examplePaste').textContent='Image ready · paste another or choose a different file';
  }
  $('examplePaste').addEventListener('click',()=>$('exampleImageFile').click());
  $('examplePaste').addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();$('exampleImageFile').click();}});
  document.addEventListener('paste',async event=>{if($('groupStudent').hidden)return;const item=[...(event.clipboardData?.items||[])].find(item=>item.type.startsWith('image/'));if(!item)return;event.preventDefault();try{await prepareImage(item.getAsFile());status('Image ready to add with your example.');}catch(error){status(error.message,true);}});
  $('exampleImageFile').addEventListener('change',async event=>{const file=event.target.files[0];if(!file)return;try{await prepareImage(file);status('Image ready to add with your example.');}catch(error){status(error.message,true);}});
  $('clearExampleImage').addEventListener('click',clearPendingImage);
  $('exampleForm').addEventListener('submit',async event=>{event.preventDefault();if(auth?.role!=='student')return;const form=event.currentTarget,data=new FormData(form),id=crypto.randomUUID();status('Reading link preview and saving…');try{const result=await request('/examples/'+id,'PUT',{model:data.get('model'),title:data.get('title'),url:data.get('url'),source:data.get('source'),imageData:pendingImageData},auth.code);renderStudent(result);form.reset();clearPendingImage();status('Example saved. Add at least one example of each model.');}catch(error){status(error.message,true);}});
  $('studentExamples').addEventListener('click',async event=>{const button=event.target.closest('.remove-example');if(!button||auth?.role!=='student')return;try{renderStudent(await request('/examples/'+button.dataset.id,'DELETE',null,auth.code));}catch(error){status(error.message,true);}});
  try{const saved=JSON.parse(sessionStorage.getItem(sessionKey)||'null');if(saved?.role==='student'&&saved.code){auth=saved;show(auth.role);refresh().then(startPolling);}else sessionStorage.removeItem(sessionKey);}catch{}
})();

