(() => {
  const $ = id => document.getElementById(id);
  const canvases = [$('cloudGround'), $('cloudSurface')];
  const status = $('cloudStatus');
  let data = null, loading = false, yaw = -.75, pitch = .62;
  let zoom = 1, density = .7, scheduled = false, selectedIndex = null;
  let panX = 0, panY = 0, panMode = false, map = null, mapPoint = null;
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
  function selectIndex(index){
    if(!data)return;
    selectedIndex=index;
    const terrain=data.dtm[index],surface=data.dsm[index];
    $('cloudInspect').textContent=`Selected UTM ${Math.round(data.grid.xmin+terrain[0])} E, ${Math.round(data.grid.ymin+terrain[1])} N · DTM ${terrain[2].toFixed(1)} m · DSM ${surface[2].toFixed(1)} m · surface above ground ${(surface[2]-terrain[2]).toFixed(1)} m`;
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
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    const outline=L.polygon([corners.sw,corners.se,corners.ne,corners.nw],{
      color:'#d74f1e',weight:3,fillColor:'#f47b41',fillOpacity:.12
    }).addTo(map);
    map.fitBounds(outline.getBounds().pad(.1));
    L.control.scale({imperial:false}).addTo(map);
    const selectFromMap=event=>{
      if(!data||!outline.getBounds().contains(event.latlng))return;
      const fx=clamp((event.latlng.lng-corners.sw[1])/(corners.se[1]-corners.sw[1]),0,.9999);
      const fy=clamp((event.latlng.lat-corners.sw[0])/(corners.nw[0]-corners.sw[0]),0,.9999);
      const size=data.grid.size;
      selectIndex(Math.floor(fy*size)*size+Math.floor(fx*size));
    };
    outline.on('click',selectFromMap);
    map.on('click',selectFromMap);
    requestAnimationFrame(()=>map.invalidateSize());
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
            y: height / 2 + 35 + (depth * sinP - z * cosP) * scale + panY,
            depth: depth * cosP + z * sinP, z: point[2]};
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

  function draw(canvas, points, gridPoints) {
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
      visible.push(p(points[i]));
    }
    visible.sort((a,b) => a.depth - b.depth);
    for(const point of visible){
      ctx.fillStyle = colour(point.z);
      ctx.fillRect(point.x - 1.25, point.y - 1.25, 2.5, 2.5);
    }
    if(selectedIndex !== null){
      const selected = p(gridPoints[selectedIndex]);
      ctx.beginPath();ctx.arc(selected.x, selected.y, 8, 0, Math.PI*2);
      ctx.strokeStyle = '#fff7bf';ctx.lineWidth = 3;ctx.stroke();
      ctx.beginPath();ctx.arc(selected.x, selected.y, 3, 0, Math.PI*2);
      ctx.fillStyle = '#fff7bf';ctx.fill();
    }
    ctx.fillStyle = '#d1e8e1';ctx.font = '600 17px DM Sans, sans-serif';
    ctx.fillText('UVic campus area · 900 × 900 m', 20, 29);
    ctx.fillStyle = '#a5c8c1';ctx.font = '13px DM Sans, sans-serif';
    ctx.fillText(`${visible.length.toLocaleString()} displayed points`, 20, height - 19);
  }

  function render() {
    scheduled = false;
    if(!data || $('cloudPanel').hidden) return;
    const mode = document.querySelector('input[name="cloudMode"]:checked').value;
    const ground = mode === 'raw' ? data.raw_ground : data.dtm;
    const surface = mode === 'raw' ? data.raw_first : data.dsm;
    draw(canvases[0], ground, data.dtm); draw(canvases[1], surface, data.dsm);
    $('cloudGroundCount').textContent = mode === 'raw'
      ? `${ground.length.toLocaleString()} sampled ground-classified returns from the source tile`
      : `${ground.length.toLocaleString()} 5 m terrain-height samples`;
    $('cloudSurfaceCount').textContent = mode === 'raw'
      ? `${surface.length.toLocaleString()} sampled first returns (ground and non-ground)`
      : `${surface.length.toLocaleString()} 5 m top-surface samples`;
  }
  function schedule() {if(!scheduled){scheduled = true;requestAnimationFrame(render);}}

  async function load() {
    initMap();
    if(data || loading) {schedule();return;}
    loading = true;
    try {
      const response = await fetch('uvic-cloud.json');
      if(!response.ok) throw Error(`HTTP ${response.status}`);
      data = await response.json();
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
    yaw = -.75; pitch = .62; zoom = 1; panX=0;panY=0;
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
