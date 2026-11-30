(() => {
  const $ = id => document.getElementById(id);
  const canvases = [$('cloudGround'), $('cloudSurface')];
  const status = $('cloudStatus');
  let data = null, loading = false, yaw = 0, pitch = 1.18;
  let zoom = 1, density = .7, scheduled = false, selectedIndex = null;
  let panX = 0, panY = 0, panMode = false, map = null, mapPoint = null;
  let buildings = [], cornett = null, cornettIndex = null, selectedLandmark = '';
  let rawTypes = [], gridTypes = [];
  const corners = {
    sw: [48.46290094245782, -123.3158577009899],
    se: [48.46293370947339, -123.30368349582544],
    nw: [48.47099762694772, -123.31590794877617],
    ne: [48.47103040323192, -123.30373180696913]
  };
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const lerp = (a,b,t) => a+(b-a)*t;

  function coordinate(x,y){
    const fx=x/900,fy=y/900;
    return [0,1].map(i=>lerp(lerp(corners.sw[i],corners.se[i],fx),lerp(corners.nw[i],corners.ne[i],fx),fy));
  }
  function localPoint(lat,lng){
    const ax=corners.se[1]-corners.sw[1], ay=corners.se[0]-corners.sw[0];
    const bx=corners.nw[1]-corners.sw[1], by=corners.nw[0]-corners.sw[0];
    const dx=lng-corners.sw[1], dy=lat-corners.sw[0], det=ax*by-ay*bx;
    return [(dx*by-dy*bx)/det*900,(ax*dy-ay*dx)/det*900];
  }
  function insideRing(lng,lat,ring){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[i],b=ring[j];
      if((a[1]>lat)!==(b[1]>lat) && lng<(b[0]-a[0])*(lat-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
    }
    return inside;
  }
  function insideFeature(lat,lng,feature){
    const rings=feature.geometry.coordinates;
    return insideRing(lng,lat,rings[0]) && !rings.slice(1).some(ring=>insideRing(lng,lat,ring));
  }
  function inBuilding(lat,lng){
    return buildings.some(feature=>{
      const box=feature.box;
      return lng>=box[0]&&lng<=box[2]&&lat>=box[1]&&lat<=box[3]&&insideFeature(lat,lng,feature);
    });
  }
  function classify(point){
    const size=data.grid.size;
    const col=clamp(Math.floor(point[0]/5),0,size-1),row=clamp(Math.floor(point[1]/5),0,size-1);
    const above=point[2]-data.dtm[row*size+col][2];
    if(above<1.5) return 'ground';
    const [lat,lng]=coordinate(point[0],point[1]);
    return inBuilding(lat,lng)?'building':'vegetation';
  }
  function prepareTypes(){
    rawTypes=data.raw_first.map(classify);
    gridTypes=data.dsm.map(classify);
    if(cornett){
      const ring=cornett.geometry.coordinates[0];
      const centre=ring.reduce((sum,p)=>[sum[0]+p[0]/ring.length,sum[1]+p[1]/ring.length],[0,0]);
      let best=Infinity;
      for(let i=0;i<data.dsm.length;i++){
        if(gridTypes[i]!=='building')continue;
        const [lat,lng]=coordinate(data.dsm[i][0],data.dsm[i][1]);
        if(!insideFeature(lat,lng,cornett))continue;
        const d=((lng-centre[0])*74000)**2+((lat-centre[1])*111000)**2;
        if(d<best){best=d;cornettIndex=i;}
      }
    }
  }
  function selectIndex(index, landmark=''){
    if(!data)return;
    selectedIndex=index;selectedLandmark=landmark;
    const terrain=data.dtm[index],surface=data.dsm[index];
    $('cloudInspect').textContent=`${landmark?landmark+' · ':''}Selected UTM ${Math.round(data.grid.xmin+terrain[0])} E, ${Math.round(data.grid.ymin+terrain[1])} N · DTM ${terrain[2].toFixed(1)} m · DSM ${surface[2].toFixed(1)} m · surface above ground ${(surface[2]-terrain[2]).toFixed(1)} m`;
    if(map){
      const latlng=coordinate(terrain[0],terrain[1]);
      if(!mapPoint)mapPoint=L.circleMarker(latlng,{radius:7,color:'#fff',weight:2,fillColor:'#d74f1e',fillOpacity:1}).addTo(map);
      else mapPoint.setLatLng(latlng);
    }
    schedule();
  }
  function initMap(){
    if(map){requestAnimationFrame(()=>map.invalidateSize());return;}
    if(typeof L==='undefined'){
      $('cloudMap').textContent='Map unavailable. Use the OpenStreetMap link to view the campus area.';
      return;
    }
    map=L.map('cloudMap',{zoomControl:true,scrollWheelZoom:true,zoomSnap:.25});
    const streets=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    const imagery=L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{
      maxZoom:20,attribution:'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community'
    });
    L.control.layers({'OpenStreetMap':streets,'High-resolution imagery':imagery},null,{collapsed:false,position:'topright'}).addTo(map);
    const outline=L.polygon([corners.sw,corners.se,corners.ne,corners.nw],{
      color:'#d74f1e',weight:3,fillColor:'#f47b41',fillOpacity:.12
    }).addTo(map);
    if(cornett){
      L.geoJSON(cornett,{style:{color:'#f5bc44',weight:3,fillColor:'#f5bc44',fillOpacity:.18}})
        .bindTooltip('Cornett Building',{permanent:true,direction:'top',className:'cornett-tooltip'}).addTo(map);
    }
    map.fitBounds(outline.getBounds().pad(.1));
    L.control.scale({imperial:false}).addTo(map);
    const north=L.control({position:'bottomright'});
    north.onAdd=()=>{
      const label=L.DomUtil.create('div','cloud-map-compass');
      label.textContent='N ↑';
      return label;
    };
    north.addTo(map);
    const selectFromMap=event=>{
      if(!data||!outline.getBounds().contains(event.latlng))return;
      const [x,y]=localPoint(event.latlng.lat,event.latlng.lng);
      const fx=clamp(x/900,0,.9999),fy=clamp(y/900,0,.9999);
      const size=data.grid.size;
      selectIndex(Math.floor(fy*size)*size+Math.floor(fx*size));
    };
    outline.on('click',selectFromMap);
    map.on('click',selectFromMap);
    requestAnimationFrame(()=>map.invalidateSize());
  }
  function locateCornett(){
    if(!data||cornettIndex===null)return;
    selectIndex(cornettIndex,'Cornett Building');
    yaw=0;pitch=1.18;
    zoom=3; $('cloudZoom').value='3'; $('cloudZoomLabel').textContent='3.0×';
    panX=0;panY=0;
    const point=project(data.dsm[cornettIndex],Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),.52*zoom,canvases[1].width,canvases[1].height);
    panX+=canvases[1].width/2-point.x;
    panY+=canvases[1].height/2-point.y;
    if(map) map.flyTo(coordinate(data.dsm[cornettIndex][0],data.dsm[cornettIndex][1]),18);
    schedule();
  }

  function colour(z) {
    const t = clamp((z - 36) / 60, 0, 1);
    const stops = [[72, 194, 169], [149, 208, 123], [237, 190, 96], [241, 120, 91]];
    const at = t * 3, i = Math.min(2, Math.floor(at)), f = at - i;
    return `rgb(${stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f)).join(',')})`;
  }

  function project(point, cosY, sinY, cosP, sinP, scale, width, height) {
    const x = point[0] - 450, y = point[1] - 450, z = (point[2] - 37) * 4;
    const across = x * cosY - y * sinY;
    const depth = x * sinY + y * cosY;
    return {x: width / 2 + across * scale + panX,
            y: height / 2 + 35 + (-depth * sinP - z * cosP) * scale + panY,
            depth: -depth * cosP + z * sinP, z: point[2]};
  }

  function setZoom(value, canvas, focusX, focusY) {
    const next = clamp(Math.round(value * 10) / 10, .7, 6);
    if(next === zoom) return;
    const ratio = next / zoom;
    panX += (1 - ratio) * (focusX - canvas.width / 2 - panX);
    panY += (1 - ratio) * (focusY - canvas.height / 2 - 35 - panY);
    zoom = next;
    $('cloudZoom').value = String(zoom);
    $('cloudZoomLabel').textContent = zoom.toFixed(1) + '×';
    schedule();
  }

  function draw(canvas, points, gridPoints, types=null) {
    const ctx = canvas.getContext('2d'), width = canvas.width, height = canvas.height;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch), scale = .52 * zoom;
    ctx.fillStyle = '#102c37'; ctx.fillRect(0, 0, width, height);
    const p = point => project(point, cosY, sinY, cosP, sinP, scale, width, height);
    ctx.strokeStyle = '#47727c88'; ctx.lineWidth = 1;
    const line = (a, b) => {const from=p(a), to=p(b);ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();};
    for(let m=0;m<=900;m+=100){line([m,0,37],[m,900,37]);line([0,m,37],[900,m,37]);}
    const visible = [];
    for(let i=0;i<points.length;i++){
      if(((Math.imul(i + 1, 2654435761) >>> 0) % 100) >= density * 100) continue;
      const type=types?.[i];
      if(type&&!document.querySelector(`[data-cloud-type="${type}"]`).checked)continue;
      visible.push({...p(points[i]),type});
    }
    visible.sort((a,b) => a.depth - b.depth);
    for(const point of visible){
      ctx.fillStyle = point.type?({ground:'#57c9d3',building:'#f0b44d',vegetation:'#91d875'}[point.type]):colour(point.z);
      ctx.fillRect(point.x - 1.25, point.y - 1.25, 2.5, 2.5);
    }
    const cornerSize=data.grid.size;
    const cornersToLabel=[['SW',0],['SE',cornerSize-1],['NW',(cornerSize-1)*cornerSize],['NE',cornerSize*cornerSize-1]];
    ctx.font='700 13px DM Sans, sans-serif';
    for(const [name,index] of cornersToLabel){
      const corner=p(data.dtm[index]);
      if(corner.x<10||corner.x>width-32||corner.y<36||corner.y>height-32)continue;
      ctx.fillStyle='#f9f7e8';ctx.fillRect(corner.x-3,corner.y-19,31,20);
      ctx.fillStyle='#173a39';ctx.fillText(name,corner.x+2,corner.y-4);
    }
    if(selectedIndex !== null){
      const selected = p(gridPoints[selectedIndex]);
      ctx.beginPath();ctx.arc(selected.x, selected.y, 8, 0, Math.PI*2);
      ctx.strokeStyle = '#fff7bf';ctx.lineWidth = 3;ctx.stroke();
      ctx.beginPath();ctx.arc(selected.x, selected.y, 3, 0, Math.PI*2);
      ctx.fillStyle = '#fff7bf';ctx.fill();
      if(selectedLandmark){
        ctx.font='700 15px DM Sans, sans-serif';
        const labelWidth=ctx.measureText(selectedLandmark).width+16;
        const labelX=clamp(selected.x+13,8,width-labelWidth-8),labelY=clamp(selected.y-28,8,height-31);
        ctx.fillStyle='#fff9e8';ctx.fillRect(labelX,labelY,labelWidth,25);
        ctx.fillStyle='#173a39';ctx.fillText(selectedLandmark,labelX+8,labelY+18);
      }
    }
    ctx.fillStyle = '#d1e8e1';ctx.font = '600 17px DM Sans, sans-serif';
    ctx.fillText('UVic campus area · 900 × 900 m', 20, 29);
    ctx.fillStyle = '#a5c8c1';ctx.font = '13px DM Sans, sans-serif';
    ctx.fillText(`${visible.length.toLocaleString()} displayed points`, 20, height - 19);
    const origin=p([450,450,37]), north=p([450,550,37]), east=p([550,450,37]);
    const cx=width-59,cy=height-57;
    ctx.fillStyle='#0b2530e8';ctx.fillRect(cx-39,cy-36,78,74);
    const axis=(target,label)=>{
      const dx=target.x-origin.x,dy=target.y-origin.y,length=Math.hypot(dx,dy)||1;
      const tx=cx+dx/length*23,ty=cy+dy/length*23;
      ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(tx,ty);
      ctx.strokeStyle='#fff7cf';ctx.lineWidth=2.4;ctx.stroke();
      ctx.fillStyle='#fff7cf';ctx.font='800 15px DM Sans, sans-serif';
      ctx.fillText(label,tx+dx/length*5-5,ty+dy/length*5+5);
    };
    axis(north,'N');axis(east,'E');
  }

  function render() {
    scheduled = false;
    if(!data || $('cloudPanel').hidden) return;
    const mode = document.querySelector('input[name="cloudMode"]:checked').value;
    const ground = mode === 'raw' ? data.raw_ground : data.dtm;
    const surface = mode === 'raw' ? data.raw_first : data.dsm;
    draw(canvases[0], ground, data.dtm);
    draw(canvases[1], surface, data.dsm, mode==='raw'?rawTypes:gridTypes);
    $('cloudGroundCount').textContent = mode === 'raw'
      ? `${ground.length.toLocaleString()} sampled ground-classified returns from the source tile`
      : `${ground.length.toLocaleString()} 5 m terrain-height samples`;
    $('cloudSurfaceCount').textContent = mode === 'raw'
      ? `${surface.length.toLocaleString()} sampled first returns · coloured by terrain height and mapped footprints`
      : `${surface.length.toLocaleString()} 5 m top-surface samples · coloured by terrain height and mapped footprints`;
  }
  function schedule() {if(!scheduled){scheduled = true;requestAnimationFrame(render);}}

  async function load() {
    if(data || loading) {schedule();return;}
    loading = true;
    try {
      const [response,footprints]=await Promise.all([fetch('uvic-cloud.json'),fetch('uvic-buildings.geojson')]);
      if(!response.ok) throw Error(`HTTP ${response.status}`);
      if(!footprints.ok) throw Error(`building map HTTP ${footprints.status}`);
      data = await response.json();
      const shapes=await footprints.json();
      buildings=shapes.features.map(feature=>{
        const coords=feature.geometry.coordinates[0];
        feature.box=[Math.min(...coords.map(p=>p[0])),Math.min(...coords.map(p=>p[1])),Math.max(...coords.map(p=>p[0])),Math.max(...coords.map(p=>p[1]))];
        return feature;
      });
      cornett=buildings.find(feature=>feature.properties.name==='Cornett Building');
      prepareTypes();
      initMap();
      const s = data.source, grid = data.grid;
      status.textContent = `${s.point_count_crop.toLocaleString()} source returns in the campus-area crop · ${grid.ground_cells_observed.toLocaleString()} observed ground cells · ${s.year} survey`;
      schedule();
    } catch(error) {
      status.textContent = `The LiDAR sample could not be loaded (${error.message}). Please refresh the page.`;
      status.classList.add('error');
    } finally {loading = false;}
  }

  $('cloudTab').addEventListener('click', load);
  if(!$('cloudPanel').hidden) load();
  document.querySelectorAll('input[name="cloudMode"]').forEach(input => input.addEventListener('change', schedule));
  document.querySelectorAll('[data-cloud-type]').forEach(input=>input.addEventListener('change',schedule));
  $('locateCornett').addEventListener('click',locateCornett);
  $('cloudDensity').addEventListener('input', event => {
    density = Number(event.target.value) / 100;
    $('cloudDensityLabel').textContent = event.target.value + '%'; schedule();
  });
  $('cloudZoom').addEventListener('input', event => {
    setZoom(Number(event.target.value), canvases[0], canvases[0].width / 2, canvases[0].height / 2 + 35);
  });
  document.querySelectorAll('[data-cloud-zoom]').forEach(button => button.addEventListener('click', () => {
    const canvas = button.closest('figure').querySelector('canvas');
    const step = button.dataset.cloudZoom === 'in' ? .5 : -.5;
    setZoom(zoom + step, canvas, canvas.width / 2, canvas.height / 2 + 35);
  }));
  $('cloudReset').addEventListener('click', () => {
    yaw = 0; pitch = 1.18; zoom = 1; panX=0;panY=0;
    $('cloudZoom').value = 1; $('cloudZoomLabel').textContent = '1.0×'; schedule();
  });
  $('cloudPanMode').addEventListener('click',()=>{
    panMode=!panMode;
    $('cloudPanMode').setAttribute('aria-pressed',String(panMode));
    $('cloudPanMode').textContent=panMode?'Rotate 3D view':'Pan 3D view';
    for(const canvas of canvases)canvas.classList.toggle('pan-mode',panMode);
  });
  for(const canvas of canvases) {
    canvas.addEventListener('wheel', event => {
      if(!data) return;
      event.preventDefault();
      const rect=canvas.getBoundingClientRect();
      const x=(event.clientX-rect.left)*canvas.width/rect.width;
      const y=(event.clientY-rect.top)*canvas.height/rect.height;
      setZoom(zoom*(event.deltaY<0?1.25:.8),canvas,x,y);
    },{passive:false});
    let last = null, origin = null, moved = false;
    canvas.addEventListener('pointerdown', event => {last = [event.clientX,event.clientY];origin = last;moved = false;canvas.setPointerCapture(event.pointerId);});
    canvas.addEventListener('pointermove', event => {
      if(!last) return;
      if(Math.hypot(event.clientX-origin[0],event.clientY-origin[1])>5)moved=true;
      if(panMode||event.shiftKey){
        const rect=canvas.getBoundingClientRect();
        panX+=(event.clientX-last[0])*canvas.width/rect.width;
        panY+=(event.clientY-last[1])*canvas.height/rect.height;
      }else{
        yaw += (event.clientX - last[0]) * .009;
        pitch = clamp(pitch + (event.clientY - last[1]) * .005, .18, 1.36);
      }
      last = [event.clientX,event.clientY]; schedule();
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type, () => {last=null;});
    canvas.addEventListener('click', event => {
      if(!data || moved) return;
      const rect=canvas.getBoundingClientRect(),px=(event.clientX-rect.left)*canvas.width/rect.width;
      const py=(event.clientY-rect.top)*canvas.height/rect.height;
      const grid=canvas===canvases[0]?data.dtm:data.dsm;
      const cosY=Math.cos(yaw),sinY=Math.sin(yaw),cosP=Math.cos(pitch),sinP=Math.sin(pitch);
      let best=-1,distance=Infinity;
      for(let i=0;i<grid.length;i++){
        const p=project(grid[i],cosY,sinY,cosP,sinP,.52*zoom,canvas.width,canvas.height);
        const d=(p.x-px)**2+(p.y-py)**2;
        if(d<distance){best=i;distance=d;}
      }
      if(best<0 || distance>32**2)return;
      selectIndex(best);
    });
    canvas.addEventListener('keydown', event => {
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      yaw += (event.key==='ArrowLeft' ? -.12 : event.key==='ArrowRight' ? .12 : 0);
      pitch = clamp(pitch + (event.key==='ArrowUp' ? -.08 : event.key==='ArrowDown' ? .08 : 0), .18, 1.36);
      schedule();
    });
  }
})();
