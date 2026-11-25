(() => {
  const $ = id => document.getElementById(id);
  const API = 'https://geog328-terrain-classroom.skwldnjs57.chatgpt.site';
  const sessionKey = 'geog328-terrain-group-v1';
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const tabs = ['dem','tin','examples'];
  let uvic, sooke, uvicMap, uvicOverlay, aMarker, bMarker, transect;
  let endpoint = 'A';
  let auth = null, snapshot = null, pollTimer = null, saveTimer = null;
  const panel = name => $(name + 'Panel');
  function activate(name) {
    for (const tab of tabs) {
      const active = tab === name;
      panel(tab).hidden = !active;
      $(tab + 'Tab').classList.toggle('active', active);
      $(tab + 'Tab').setAttribute('aria-selected', String(active));
    }
    history.replaceState(null, '', location.pathname + '?activity=' + name);
    if (name === 'dem' && uvicMap) setTimeout(() => uvicMap.invalidateSize(), 10);
    window.scrollTo({top:0,behavior:'smooth'});
  }
  for (const tab of tabs) $(tab + 'Tab').addEventListener('click', () => activate(tab));
  const initial = new URL(location.href).searchParams.get('activity');
  if (tabs.includes(initial)) activate(initial);

  const clamp = (v,min,max) => Math.max(min,Math.min(max,v));
  const lerp = (a,b,t) => a+(b-a)*t;
  function gridValue(array,rows,cols,x,y) {
    const gx=clamp(x,0,1)*(cols-1), gy=clamp(y,0,1)*(rows-1);
    const c=Math.floor(gx), r=Math.floor(gy), tx=gx-c, ty=gy-r;
    const at=(row,col)=>array[clamp(row,0,rows-1)*cols+clamp(col,0,cols-1)];
    const p=[at(r,c),at(r,c+1),at(r+1,c),at(r+1,c+1)];
    if (p.some(v=>v==null)) return null;
    return lerp(lerp(p[0],p[1],tx),lerp(p[2],p[3],tx),ty);
  }
  const ramp=[[40,107,115],[133,185,153],[224,232,171],[222,166,100],[146,80,79]];
  function colour(value,min,max,alpha=1) {
    const t=clamp((value-min)/(max-min),0,.9999)*(ramp.length-1),i=Math.floor(t),f=t-i;
    const rgb=ramp[i].map((v,k)=>Math.round(lerp(v,ramp[i+1][k],f)));
    return `rgba(${rgb.join(',')},${alpha})`;
  }
  const xyToLatLng=(x,y,bounds)=>[lerp(bounds[2],bounds[0],y),lerp(bounds[1],bounds[3],x)];
  const latLngToXY=(lat,lng,bounds)=>[(lng-bounds[1])/(bounds[3]-bounds[1]),(bounds[2]-lat)/(bounds[2]-bounds[0])];
  function mapImage(source) {
    const canvas=document.createElement('canvas');canvas.width=540;canvas.height=440;
    const ctx=canvas.getContext('2d'),data=uvic.samples[source];
    for(let y=0;y<canvas.height;y+=4) for(let x=0;x<canvas.width;x+=4){
      const value=gridValue(data,uvic.rows,uvic.cols,x/canvas.width,y/canvas.height);
      ctx.fillStyle=value==null?'#d8e5dc':colour(value,0,100,.93);
      ctx.fillRect(x,y,4,4);
    }
    return canvas.toDataURL('image/png');
  }
  function distance(a,b){const R=6371000,toRad=Math.PI/180,dlat=(b[0]-a[0])*toRad,dlon=(b[1]-a[1])*toRad;const q=Math.sin(dlat/2)**2+Math.cos(a[0]*toRad)*Math.cos(b[0]*toRad)*Math.sin(dlon/2)**2;return R*2*Math.atan2(Math.sqrt(q),Math.sqrt(1-q));}
  function renderProfile(){
    if(!uvic||!aMarker||!bMarker)return;
    const a=aMarker.getLatLng(),b=bMarker.getLatLng(),start=[a.lat,a.lng],end=[b.lat,b.lng];
    const km=distance(start,end)/1000;
    const series={cdem:[],cdsm:[]};
    for(let i=0;i<81;i++){
      const t=i/80,lat=lerp(a.lat,b.lat,t),lng=lerp(a.lng,b.lng,t),[x,y]=latLngToXY(lat,lng,uvic.bounds);
      for(const source of ['cdem','cdsm'])series[source].push(gridValue(uvic.samples[source],uvic.rows,uvic.cols,x,y));
    }
    const valid=Object.values(series).flat().filter(Number.isFinite),min=Math.floor((Math.min(...valid)-5)/10)*10,max=Math.ceil((Math.max(...valid)+5)/10)*10;
    const X=i=>58+i/80*587,Y=v=>280-(v-min)/(max-min)*230;
    const path=values=>values.map((v,i)=>(i?'L':'M')+X(i).toFixed(1)+' '+Y(v).toFixed(1)).join(' ');
    const selected=$('demSurface').value;
    $('profileChart').innerHTML=`<line x1="58" y1="280" x2="646" y2="280" stroke="#668176"/><line x1="58" y1="45" x2="58" y2="280" stroke="#668176"/>${[0,.25,.5,.75,1].map(t=>`<line x1="58" x2="646" y1="${Y(lerp(min,max,t))}" y2="${Y(lerp(min,max,t))}" stroke="#dde7dc"/><text x="47" y="${Y(lerp(min,max,t))+4}" text-anchor="end" fill="#64796d" font-size="12">${Math.round(lerp(min,max,t))}</text>`).join('')}<path d="${path(series.cdem)}" fill="none" stroke="#0b7a71" stroke-width="${selected==='cdem'?4:3}"/><path d="${path(series.cdsm)}" fill="none" stroke="#d27337" stroke-width="${selected==='cdsm'?4:3}"/><text x="58" y="307" fill="#456659" font-size="13">A · 0 km</text><text x="646" y="307" text-anchor="end" fill="#456659" font-size="13">B · ${km.toFixed(2)} km</text><rect x="58" y="45" width="588" height="235" fill="transparent" id="profileHover"/>`;
    $('profileReadout').textContent=`Transect ${km.toFixed(2)} km · CDEM ${series.cdem[0].toFixed(1)} → ${series.cdem[80].toFixed(1)} m · CDSM ${series.cdsm[0].toFixed(1)} → ${series.cdsm[80].toFixed(1)} m`;
    $('profileHover').addEventListener('pointermove',event=>{const rect=$('profileChart').getBoundingClientRect();const px=(event.clientX-rect.left)/rect.width*680;const i=Math.round(clamp((px-58)/588,0,1)*80);$('profileReadout').textContent=`${(km*i/80).toFixed(2)} km from A · CDEM ${series.cdem[i].toFixed(1)} m · CDSM ${series.cdsm[i].toFixed(1)} m · difference ${(series.cdsm[i]-series.cdem[i]).toFixed(1)} m`;});
  }
  function renderUvicOverlay(){
    if(!uvicMap)return;
    if(uvicOverlay)uvicMap.removeLayer(uvicOverlay);
    const [s,w,n,e]=uvic.bounds;
    uvicOverlay=L.imageOverlay(mapImage($('demSurface').value),[[s,w],[n,e]],{opacity:.78,interactive:false}).addTo(uvicMap);
    uvicOverlay.bringToFront();
    transect?.bringToFront();aMarker?.setZIndexOffset(1000);bMarker?.setZIndexOffset(1000);
    renderProfile();
  }
  function initUvic(){
    const [s,w,n,e]=uvic.bounds;
    uvicMap=L.map('uvicMap',{minZoom:13,maxZoom:18,scrollWheelZoom:false}).fitBounds([[s,w],[n,e]]);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19}).addTo(uvicMap);
    const icon=letter=>L.divIcon({className:'transect-marker',html:`<span>${letter}</span>`,iconSize:[28,28],iconAnchor:[14,14]});
    aMarker=L.marker(xyToLatLng(.2,.5,uvic.bounds),{draggable:true,icon:icon('A')}).addTo(uvicMap);
    bMarker=L.marker(xyToLatLng(.8,.45,uvic.bounds),{draggable:true,icon:icon('B')}).addTo(uvicMap);
    transect=L.polyline([aMarker.getLatLng(),bMarker.getLatLng()],{color:'#152f32',weight:3,dashArray:'9 6'}).addTo(uvicMap);
    const update=()=>{transect.setLatLngs([aMarker.getLatLng(),bMarker.getLatLng()]);renderProfile();};
    for(const marker of [aMarker,bMarker])marker.on('drag',()=>{const pos=marker.getLatLng();marker.setLatLng([clamp(pos.lat,s,n),clamp(pos.lng,w,e)]);update();});
    uvicMap.on('click',event=>{const marker=endpoint==='A'?aMarker:bMarker;marker.setLatLng([clamp(event.latlng.lat,s,n),clamp(event.latlng.lng,w,e)]);endpoint=endpoint==='A'?'B':'A';update();});
    $('demSurface').addEventListener('change',renderUvicOverlay);
    renderUvicOverlay();
  }

  const sookeValue=(x,y)=>gridValue(sooke.elevation_m,sooke.rows,sooke.cols,x,y);
  function drawLake(ctx,w,h){
    ctx.fillStyle='rgba(68,151,177,.88)';
    for(let r=0;r<sooke.rows;r++)for(let c=0;c<sooke.cols;c++)if(sooke.lake[r*sooke.cols+c])ctx.fillRect(c*w/sooke.cols,r*h/sooke.rows,w/sooke.cols+1,h/sooke.rows+1);
    ctx.strokeStyle='#317d99';ctx.lineWidth=1.4;
    for(const ring of sooke.shoreline){ctx.beginPath();ring.forEach(([lon,lat],i)=>{const x=(lon-sooke.bounds[0])/(sooke.bounds[2]-sooke.bounds[0])*w,y=(sooke.bounds[3]-lat)/(sooke.bounds[3]-sooke.bounds[1])*h;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();}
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
  function tinPoints(count,shore){
    let seed=2166136261;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    const points=[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:1,y:1}];
    for(let i=0;i<count-4;i++){const x=.01+.98*rand(),y=.01+.98*rand();points.push({x,y});}
    if(shore){
      const main=sooke.shoreline.reduce((best,ring)=>ring.length>best.length?ring:best,[]);
      for(let i=0;i<30;i++){const [lon,lat]=main[Math.floor(i*main.length/30)];const x=(lon-sooke.bounds[0])/(sooke.bounds[2]-sooke.bounds[0]),y=(sooke.bounds[3]-lat)/(sooke.bounds[3]-sooke.bounds[1]);if(x>0&&x<1&&y>0&&y<1)points.push({x,y,shore:true});}
    }
    return points.map(point=>({...point,z:sookeValue(point.x,point.y)}));
  }
  function renderTin(){
    if(!sooke)return;
    const raster=$('rasterCanvas'),tin=$('tinCanvas'),a=raster.getContext('2d'),b=tin.getContext('2d'),w=550,h=550;
    const values=sooke.elevation_m.filter(Number.isFinite),min=Math.min(...values),max=Math.max(...values);
    a.clearRect(0,0,w,h);b.clearRect(0,0,w,h);
    for(let r=0;r<sooke.rows;r++)for(let c=0;c<sooke.cols;c++){const value=sooke.elevation_m[r*sooke.cols+c];a.fillStyle=colour(value,min,max);a.fillRect(c*w/sooke.cols,r*h/sooke.rows,w/sooke.cols+1,h/sooke.rows+1);}
    a.strokeStyle='#ffffff55';a.lineWidth=.7;for(let c=0;c<=sooke.cols;c++){a.beginPath();a.moveTo(c*w/sooke.cols,0);a.lineTo(c*w/sooke.cols,h);a.stroke();}for(let r=0;r<=sooke.rows;r++){a.beginPath();a.moveTo(0,r*h/sooke.rows);a.lineTo(w,r*h/sooke.rows);a.stroke();}drawLake(a,w,h);
    const count=Number($('tinCount').value),points=tinPoints(count,$('tinShore').checked),triangles=triangulate(points);
    $('tinCountLabel').textContent=String(count);$('tinTriangleCount').textContent=`${triangles.length} triangles`;
    b.fillStyle='#e8ece1';b.fillRect(0,0,w,h);
    for(const triangle of triangles){const p=triangle.map(i=>points[i]);b.beginPath();b.moveTo(p[0].x*w,p[0].y*h);for(let i=1;i<3;i++)b.lineTo(p[i].x*w,p[i].y*h);b.closePath();b.fillStyle=colour(p.reduce((sum,v)=>sum+v.z,0)/3,min,max);b.fill();if($('tinEdges').checked){b.strokeStyle='#284e5055';b.lineWidth=.7;b.stroke();}}
    drawLake(b,w,h);
    if($('tinShore').checked){b.fillStyle='#e5f5e9';b.strokeStyle='#153c38';for(const p of points.filter(p=>p.shore)){b.beginPath();b.arc(p.x*w,p.y*h,2.6,0,Math.PI*2);b.fill();b.stroke();}}
  }
  for(const id of ['tinCount','tinShore','tinEdges'])$(id).addEventListener('input',renderTin);
  Promise.all([fetch('uvic-dem-sources.json').then(r=>r.json()),fetch('sooke-fire-grid.json').then(r=>r.json())])
    .then(([u,s])=>{uvic=u;sooke=s;initUvic();renderTin();})
    .catch(error=>{$('profileReadout').textContent='Elevation data could not load. Please reload the page.';console.error(error);});

  async function request(path,method='GET',body,code=''){
    const response=await fetch(API+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(code?{Authorization:'Bearer '+code}:{})},body:body?JSON.stringify(body):undefined});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Request failed');return result;
  }
  const status=(message,error=false)=>{$('groupStatus').textContent=message;$('groupStatus').classList.toggle('error',error);};
  function show(role){$('groupEntry').hidden=!!role;$('groupStudent').hidden=role!=='student';$('groupInstructor').hidden=role!=='instructor';}
  function leave(){auth=null;snapshot=null;clearInterval(pollTimer);pollTimer=null;clearTimeout(saveTimer);sessionStorage.removeItem(sessionKey);show(null);status('');}
  $('leaveStudent').addEventListener('click',leave);$('leaveInstructor').addEventListener('click',leave);
  function imageCard(item,removable=false){const image=item.image?`<img src="${escapeHtml(item.image)}" alt="Preview of ${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('Preview unavailable'))">`:'Preview unavailable';return `<article class="example-card"><div class="example-image">${image}</div><div class="example-body"><b>${escapeHtml(item.model)}</b><h4>${escapeHtml(item.title)}</h4><p>${escapeHtml(item.source||'Data source not yet identified')}</p><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Open source ↗</a>${removable?`<br><button class="secondary remove-example" data-id="${escapeHtml(item.id)}" type="button">Remove</button>`:''}</div></article>`;}
  function renderStudent(data){snapshot=data;const group=data.groups[0];if(!group){leave();return;}$('groupName').textContent=group.label;$('groupCode').textContent=auth.code;if(document.activeElement!==$('comparison'))$('comparison').value=group.terrain.comparison;$('studentExamples').innerHTML=group.terrain.examples.map(item=>imageCard(item,true)).join('')||'<p>No examples yet. Add a published source above.</p>';}
  function renderInstructor(data){snapshot=data;$('instructorCount').textContent=data.groups.length;$('instructorGroups').innerHTML=data.groups.map(group=>`<article class="instructor-card"><h4>${escapeHtml(group.label)}</h4><b>Raster DEM vs. TIN</b><p>${escapeHtml(group.terrain.comparison||'No comparison yet.')}</p><b>Real-world examples</b><div class="example-grid">${group.terrain.examples.map(item=>imageCard(item)).join('')||'<p>No examples yet.</p>'}</div></article>`).join('')||'<p>Waiting for groups to check in…</p>';}
  async function refresh(){if(!auth)return;try{const data=auth.role==='instructor'?await request('/instructor','POST',{groupName:'GEOG328_instructor'}):await request('/group','GET',null,auth.code);if(auth.role==='instructor')renderInstructor(data);else renderStudent(data);status('Connected · updates automatically.');}catch(error){status(error.message,true);}}
  function startPolling(){clearInterval(pollTimer);pollTimer=setInterval(refresh,3000);}
  $('groupForm').addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.currentTarget),name=String(data.get('name')||'').trim(),code=String(data.get('code')||'').trim();status('Opening workspace…');try{if(name==='GEOG328_instructor'){auth={role:'instructor',name};renderInstructor(await request('/instructor','POST',{groupName:name}));}else{const result=code?await request('/join','POST',{name,code}):await request('/groups','POST',{name});auth={role:'student',name,code:code||result.groupCode};renderStudent(result);}sessionStorage.setItem(sessionKey,JSON.stringify(auth));show(auth.role);startPolling();status('Connected · updates automatically.');}catch(error){status(error.message,true);}});
  $('comparison').addEventListener('input',()=>{clearTimeout(saveTimer);$('saveState').textContent='Saving…';saveTimer=setTimeout(async()=>{if(auth?.role!=='student')return;try{await request('/comparison','PUT',{text:$('comparison').value},auth.code);$('saveState').textContent='Saved · your group and instructor can see this answer.';}catch(error){$('saveState').textContent=error.message;}},650);});
  $('exampleForm').addEventListener('submit',async event=>{event.preventDefault();if(auth?.role!=='student')return;const form=event.currentTarget,data=new FormData(form),id=crypto.randomUUID();status('Reading link preview and saving…');try{const result=await request('/examples/'+id,'PUT',{model:data.get('model'),title:data.get('title'),url:data.get('url'),source:data.get('source')},auth.code);renderStudent(result);form.reset();status('Example saved. The image appears when the linked page provides a public preview.');}catch(error){status(error.message,true);}});
  $('studentExamples').addEventListener('click',async event=>{const button=event.target.closest('.remove-example');if(!button||auth?.role!=='student')return;try{renderStudent(await request('/examples/'+button.dataset.id,'DELETE',null,auth.code));}catch(error){status(error.message,true);}});
  try{const saved=JSON.parse(sessionStorage.getItem(sessionKey)||'null');if(saved?.name){auth=saved;show(auth.role);refresh().then(startPolling);}}catch{}
})();

